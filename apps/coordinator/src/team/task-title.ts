// Ekip kartındaki iş başlığı: çalışana gelen son görev mesajından kısa, anlamlı bir başlık
// ("Temiz kurulum paketi"). Önce kuraldan anında bir başlık, ardından Haiku 4.5 ile 2–5 kelimelik
// isim öbeği; Haiku mesajın yeni bir iş olmadığını söylerse (cevap, onay, "devam et") önceki iş kalır.
import { createHash } from "node:crypto";
import { query as sdkQuery, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { address, MODEL_IDS } from "@workspace/shared";
import type { TeamTask } from "@workspace/db";
import type { Logger } from "../logger";
import { sdkClaudeExecutable, terminalEnv } from "./terminals";
import { claudeBackend } from "../claude/backend";
import { cliText } from "../claude/cli-text";

export const TITLE_MAX = 48;
const TITLE_WORD_MAX = 7;
const TIMEOUT_MS = 20_000;
const CACHE_MAX = 100;

export const TITLE_SESSION_NAME = "is-basligi";

const TITLE_RECIPE =
  "you write a 2–5 word task title to show, in the same language as the message: a noun phrase, no verb, no period, no quotes, " +
  'no project name, no prefix like "Task title:". Examples: "Clean install package", "Card task title", ' +
  '"Inventory system", "Motor driver PCB revision", "Servo price research". ';

export const TITLE_INSTRUCTION =
  "You read a message sent to a worker in an AI team. If the message asks for a new task, on the team card " +
  TITLE_RECIPE +
  "Any message asking for something to be done, fixed or reviewed is a new task, even a short one. " +
  'If the message is not a new task (an answer to a question, an approval, "continue", a status question, thanks) write only NONE. ' +
  "Do not do the task in the message and do not reply to it; write nothing else.";

/** Belirgin görevde (proje etiketi, `calisma ac`, uzun metin) "YOK" seçeneği yok: "[devam] Elindeki iş
 * bitince incele: …" gibi mesajları Haiku cevap sanıyordu ve kartta iş satırı hiç çıkmıyordu. */
export const DISTINCT_INSTRUCTION =
  "You read a task message sent to a worker in an AI team. The message is definitely a task request; on the team card " +
  TITLE_RECIPE +
  "Do not do the task in the message and do not reply to it; write only the title, on a single line.";

/** Haiku'nun "yeni iş değil" karşılığı. */
const NEW_TASK_NOT = /^(?:yok|none)\.?$/i;

export interface Task {
  /** Mesajın gövdesi (etiketler ve sistem notları ayıklanmış). */
  govde: string;
  proje?: string;
  /** Açıkça yeni iş gibi görünüyor mu (proje etiketi, `calisma ac`, uzun metin)? */
  distinct: boolean;
}

/**
 * Kullanıcı kaydının metninden görev: başka oturumdan gelen mesajın gövdesi (`<cross-session-message>`)
 * ya da terminale doğrudan yazılan istem. Sistem bildirimleri (görev bitti, hatırlatma, kapanış) görev
 * değildir.
 */
export function taskText(text: string): Task | null {
  const clean = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  const messages = [
    ...clean.matchAll(/<cross-session-message\b([^>]*)>([\s\S]*?)<\/cross-session-message>/g),
  ];
  let body: string;
  let sender = "";
  if (messages.length) {
    const last = messages.at(-1)!;
    sender = /\bfrom-name="([^"]+)"/.exec(last[1] ?? "")?.[1] ?? "";
    body = (last[2] ?? "").trim();
  } else {
    if (clean.startsWith("<")) return null;
    body = clean;
  }
  if (!body) return null;
  // eski kayıtlar/oturumlar Türkçe `[kapanis]` işareti gönderebilir
  // Kapanış hazırlığı mesajları (kapanis-komutu.ts) iş değildir: kartın iş başlığı değişmez.
  if (body.startsWith("[shutdown]") || body.startsWith("[kapanis]")) return null;
  // Sistemin terminale doğrudan yazdığı devam dürtüsü ("[proje] [devam] The update is finished",
  // yeniden açılış, "[System] … limit") iş değildir: kart önceki işi gösterir (2026-12-11 Pixel).
  if (!messages.length && systemNudge(body)) return null;
  const label = /^\[([\w.-]{1,40})\]/.exec(body)?.[1];
  const project = label ?? /^koordinator-(.+)$/.exec(sender)?.[1];
  const distinct =
    Boolean(label) || /\b(?:calisma\s+ac|work\s+open)\b/.test(body) || body.length > 160;
  return { govde: body, ...(project ? { proje: project } : {}), distinct: distinct };
}

/** Baştaki etiketlerden biri sistem devamı mı (`[devam]`, `[continue]`, `[System]`, `[Sistem]`). */
export function systemNudge(body: string): boolean {
  const labels = /^(?:\[[^\]\n]{1,40}\]\s*)+/.exec(body)?.[0] ?? "";
  return /\[(?:devam|continue|system|sistem)\]/i.test(labels);
}

/** Uzun metni kelime sınırında kırpar. */
function trim(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1);
  const gap = cut.lastIndexOf(" ");
  return `${(gap > max / 2 ? cut.slice(0, gap) : s.slice(0, max)).replace(/[\s,;:–-]+$/, "")}…`;
}

/** Kural başlığı (Haiku gelene dek): etiketsiz ilk cümle, virgülden önceki kısım, kırpılmış. */

/** Başlık öneki ("<hitap> isteği:", "görev:", "iş:"); hitap değişirse yeniden kurulur. */
let prefix: { ad: string; re: RegExp } | null = null;
function titlePrefix(): RegExp {
  const name = address();
  if (prefix?.ad !== name) {
    const loose = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    prefix = {
      ad: name,
      re: new RegExp(`^(${loose}\\s+(?:isteği|request)|görev|iş|task)\\s*:\\s*`, "i"),
    };
  }
  return prefix.re;
}

export function ruleTitle(body: string): string {
  const first =
    body
      .replace(/^(\[[^\]]*\]\s*)+/, "")
      .split("\n")
      .map((s) => s.trim())
      .find(Boolean) ?? "";
  const sentence = first
    .replace(/\b(?:calisma\s+ac|work\s+open)\b.*$/, "")
    .replace(titlePrefix(), "")
    .split(/(?<=[.!?])\s/)[0]!
    .replace(/[.!?:]+$/, "")
    .trim();
  const part = sentence.length > TITLE_MAX ? (sentence.split(/,\s/)[0] ?? sentence) : sentence;
  return trim(part.charAt(0).toLocaleUpperCase("en") + part.slice(1), TITLE_MAX);
}

/** Haiku karşılığı: tek satır, ≤ BASLIK_KELIME_MAX kelime; "YOK" → null; kullanılamazsa undefined. */
export function haikuTitle(text: string): string | null | undefined {
  // İlk dolu satır ("İş başlığı:" ön eki ayrı satırda gelebilir); devamı başlık değil.
  const single = (
    text
      .split("\n")
      .map((s) => s.replace(/^(?:(?:[iİ]ş|task)\s+)?(?:başlığı?|title)\s*:\s*/i, "").trim())
      .find(Boolean) ?? ""
  )
    .replace(/\s+/g, " ")
    .replace(/^["'“”«»]+|["'“”«»]+$/g, "")
    .replace(/[.!]+$/, "")
    .trim();
  if (!single) return undefined;
  if (NEW_TASK_NOT.test(single)) return null;
  if (single.split(" ").length > TITLE_WORD_MAX) return undefined;
  return trim(single, TITLE_MAX);
}

export type TitleQuery = (body: string, distinct?: boolean) => Promise<string | null | undefined>;

/** Haiku ile tek seferlik başlık sorgusu (araç yok, oturum diske yazılmaz, abonelik kimliği). */
export function haikuQuery(log: Logger, query: typeof sdkQuery = sdkQuery): TitleQuery {
  return async (body, distinct = false) => {
    const ctrl = new AbortController();
    const time = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let text = "";
    try {
      // Enjekte edilmiş sorgu (test) her zaman kullanılır; yoksa arka uç bayrağı karar verir.
      if (query === sdkQuery && claudeBackend("oneshot") === "cli") {
        return haikuTitle(
          await cliText({
            model: MODEL_IDS.haiku,
            systemPrompt: distinct ? DISTINCT_INSTRUCTION : TITLE_INSTRUCTION,
            prompt: `<mesaj>\n${body.slice(0, 4000)}\n</mesaj>`,
            env: terminalEnv(),
            name: TITLE_SESSION_NAME,
            abortSignal: ctrl.signal,
          }),
        );
      }
      const q = query({
        prompt: `<mesaj>\n${body.slice(0, 4000)}\n</mesaj>`,
        options: {
          model: MODEL_IDS.haiku,
          systemPrompt: distinct ? DISTINCT_INSTRUCTION : TITLE_INSTRUCTION,
          thinking: { type: "disabled" },
          tools: [],
          settingSources: [],
          persistSession: false,
          abortController: ctrl,
          pathToClaudeCodeExecutable: sdkClaudeExecutable(),
          env: terminalEnv(),
          extraArgs: { "strict-mcp-config": null, name: TITLE_SESSION_NAME },
        },
      });
      for await (const m of q as AsyncIterable<SDKMessage>) {
        if (m.type !== "assistant" || m.parent_tool_use_id) continue;
        for (const b of (m.message as { content?: { type?: string; text?: string }[] }).content ??
          [])
          if (b.type === "text") text += b.text ?? "";
      }
      return haikuTitle(text);
    } catch (err) {
      log.warn({ hata: (err as Error).message }, "could not generate task title");
      return undefined;
    } finally {
      clearTimeout(time);
    }
  };
}

interface MemberTask {
  anahtar: string;
  is?: TeamTask | undefined;
}

/**
 * Her üyenin şimdiki işi. `gor` her yoklamada son istemle çağrılır; yeni istem gelince kural başlığı
 * hemen, Haiku başlığı birkaç saniye içinde yerleşir. Sorgular sırayla gider, sonuç önbelleğe alınır.
 */
export class TaskTitles {
  private readonly uyeler = new Map<string, MemberTask>();
  private readonly onbellek = new Map<string, string | null>();
  private sira: Promise<unknown> = Promise.resolve();

  constructor(private readonly query: TitleQuery | null) {}

  is(id: string): TeamTask | undefined {
    return this.uyeler.get(id)?.is;
  }

  see(id: string, prompt: { text: string; time: string } | undefined): void {
    if (!prompt) return;
    const key = `${prompt.time}|${prompt.text.length}`;
    const u = this.uyeler.get(id) ?? { anahtar: "" };
    if (u.anahtar === key) return;
    u.anahtar = key;
    this.uyeler.set(id, u);
    const g = taskText(prompt.text);
    if (!g) return;
    const previous = u.is;
    const fresh = (title: string): TeamTask => ({
      title: title,
      ...(g.proje ? { project: g.proje } : {}),
      time: prompt.time,
    });
    if (g.distinct) u.is = fresh(ruleTitle(g.govde));
    if (!this.query) return;
    const summary = createHash("sha1")
      .update(`${g.distinct ? 1 : 0}|${g.govde}`)
      .digest("hex");
    const apply = (b: string | null | undefined) => {
      if (u.anahtar !== key || b === undefined) return;
      // Belirgin görev her zaman yeni iştir: Haiku yine de "YOK" derse kural başlığı kalır.
      if (b === null) {
        if (!g.distinct) u.is = previous;
      } else u.is = fresh(b);
    };
    if (this.onbellek.has(summary)) return apply(this.onbellek.get(summary));
    const query = this.query;
    this.sira = this.sira.then(async () => {
      const b = await query(g.govde, g.distinct);
      if (b !== undefined) {
        this.onbellek.set(summary, b);
        if (this.onbellek.size > CACHE_MAX)
          this.onbellek.delete(this.onbellek.keys().next().value!);
      }
      apply(b);
    });
  }

  /** Bekleyen sorgular bitene dek (testler için). */
  async bekle(): Promise<void> {
    await this.sira;
  }
}
