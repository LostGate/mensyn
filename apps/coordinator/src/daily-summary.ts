// Günlük özet + iş önerisi (2026-11-16): her gün seçilen saatte (varsayılan 12:00, İstanbul) Toplantı >
// Günlük özet sekmesine tek kart ve telefona tek bildirim (sohbete düşmez). Makine o saatte kapalıysa açılınca bir kez.
// Veri deterministik toplanır (main birleşmeleri, onaylanan kartlar, biten kuyruk işleri, açık onay
// kartları, projelerin .memory/status.md notları); tek kısa model çağrısı bunu sade dile çevirip 2–3 öneri
// seçer. Hiçbir iş kendiliğinden başlamaz: sekmedeki "Başlat" (/api/gunluk-ozet) öneriyi kuyruğa ekler.
import { execFile } from "node:child_process";
import { MEMORY_FILES, memoryPath } from "@workspace/shared/yerlesim";
import { existsSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { query as sdkQuery, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  chatMessages,
  budgetRefresh,
  cardBudgetRefresh,
  approvalCards,
  approvalList,
  projects,
  queueItems,
  logSummarySave,
  agendaFocus,
  topicLedger,
  suggestionTopicText,
  summaryTrace,
  summaryTraceWrite,
  lastLogSummary,
  type Db,
  type LogSummaryItem,
  readSetting,
  writeSetting,
} from "@workspace/db";
import {
  LOG_SUMMARY_LAST_DAY_KEY,
  MODEL_IDS,
  hourMinute,
  isTopicHidden,
  summaryDecision,
  fingerTrace,
  type TopicRecord,
  type LogPending,
  type LogSuggestion,
  type LogSummary,
  type SuggestionSize,
} from "@workspace/shared";
import type { Logger } from "./logger";
import { readPreferences } from "./prefs";
import { LOG_SUMMARY_NOTIFICATION } from "./push";
import { localParts } from "./time";
import { pickText, uiLanguage, type UiLanguage } from "./ui-language";
import { sdkClaudeExecutable, terminalEnv } from "./team/terminals";
import { claudeBackend } from "./claude/backend";
import { cliText } from "./claude/cli-text";
import { activeSetup, address } from "@workspace/shared";

const run = promisify(execFile);

const MAX_SUGGESTION = 3;
const MAX_FINISHED = 6;
const MAX_BEKLEYEN = 5;
/** Model çağrısının zaman aşımı. */
const MODEL_TIMEOUT_MS = 120_000;
/** Bugün ele alındıktan sonra girdiye yeniden bakma aralığı (gün içi tazeleme için). */
const GLANCE_INTERVAL_MS = 15 * 60_000;
const STATUS_HEAD = 1200;
const STATUS_TAIL = 3500;

// ---------------------------------------------------------------- zamanlama

/** Ayar açık ve günün özet saati geçti mi (bugün yazılıp yazılmadığına bakmaz). */
export function isSummaryHourPassed(db: Db, now = new Date()): boolean {
  const p = readPreferences(db);
  if (!p.dailySummary) return false;
  const { hour, minute } = localParts(now);
  const [h, m] = hourMinute(p.dailySummaryTime);
  return hour * 60 + minute >= h * 60 + m;
}

/** Bugünün özeti zamanı geldi mi: ayar açık, saat geçti ve bugün yazılmadı. */
export function isSummaryTime(db: Db, now = new Date()): boolean {
  const p = readPreferences(db);
  if (!p.dailySummary) return false;
  const { date, hour, minute } = localParts(now);
  const [h, m] = hourMinute(p.dailySummaryTime);
  return hour * 60 + minute >= h * 60 + m && readSetting(db, LOG_SUMMARY_LAST_DAY_KEY) !== date;
}

// ---------------------------------------------------------------- profil

export interface ProfilePriority {
  /** Öncelik satırının parçaları, sırayla (küçük harf). */
  sira: string[];
  /** Bırakılan ve raftaki projelerin adları (küçük harf). */
  outside: string[];
}

const small = (s: string) => s.toLocaleLowerCase("tr");

/** Profilden öncelik sırası ("Öncelik (...): 1) A, 2) B") ve bırakılan/rafta projeler. */
export function profilePriority(text: string): ProfilePriority {
  const order: string[] = [];
  const outside: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.replace(/^\s*-\s*/, "");
    if (/^(?:öncelik|priority)\b/i.test(s)) {
      const body = s.slice(s.indexOf(":") + 1);
      for (const p of body.split(/\s*\d+\)\s*/)) if (p.trim()) order.push(small(p.trim()));
    }
    const one = /(?:bırakılanlar|dropped)[^:]*:(.*?)(?:rafta:|shelved:|$)/i.exec(s);
    if (one?.[1]) outside.push(...parts(one[1]));
    const raf = /(?:rafta|shelved):\s*(.*)$/i.exec(s);
    if (raf?.[1]) outside.push(...parts(raf[1].split(/\.\s/)[0] ?? ""));
    const rafTitle = /^\*\*([^*(]+)\((?:rafta|shelved)\)/i.exec(s);
    if (rafTitle?.[1]) outside.push(small(rafTitle[1].trim()));
  }
  return { sira: order, outside: outside };
}

function parts(s: string): string[] {
  return s
    .replace(/\([^)]*\)/g, "")
    .split(/[,;]/)
    .map((x) => small(x.replace(/\.$/, "").trim()))
    .filter((x) => x.length > 1);
}

export interface ProjectInfo {
  slug: string;
  ad: string;
  repoPath: string;
  /** Profildeki sıra (0 en önde); profilde yoksa sona. */
  sira: number;
}

/** Aktif projeler profildeki sıraya göre; bırakılan/raftakiler çıkar. */
export function projectOrder(
  ps: { slug: string; name: string; repoPath: string; category: string; priority: number }[],
  o: ProfilePriority,
): ProjectInfo[] {
  const names = (p: { slug: string; name: string; repoPath: string }) => [
    small(p.name),
    p.slug,
    small(p.repoPath.split(/[\\/]/).pop() ?? ""),
  ];
  return ps
    .filter((p) => p.category !== "kapali")
    .filter((p) => !names(p).some((a) => o.outside.some((d) => d === a || d.startsWith(a))))
    .map((p) => {
      const i = o.sira.findIndex((part) => names(p).some((a) => a && part.includes(a)));
      return {
        slug: p.slug,
        ad: p.name,
        repoPath: p.repoPath,
        sira: i === -1 ? 100 + p.priority : i,
      };
    })
    .sort((a, b) => a.sira - b.sira);
}

// ---------------------------------------------------------------- veri toplama

export interface SummaryRaw {
  tarih: string;
  projeler: (ProjectInfo & { durum: string; userLines: string[] })[];
  /** Ham "bitenler" satırları (proje adıyla). */
  bitenler: string[];
  /** Açık onay kartları: kesin bekleyenler. */
  approvals: LogPending[];
  /** Kuyrukta bekleyen/süren işler (yeniden önerilmesin). */
  openTasks: string[];
  /** Kullanıcının şu anki odağı; projeler listesinde başa alınır. */
  odak: { proje: string; ad: string } | null;
  /** Kullanıcının kapattığı ya da ertelediği konular: bir daha getirilmez. */
  closed: string[];
  /** Önceki kartta açık kalan bekleyenler: hâlâ açıksa aynı cümleyle yazılır. */
  previousPending: string[];
}

/** durum.md'nin model için kısaltılmış hâli: baş + son; otomatik görev bloğu atılır. */
export function shortenStatus(text: string): string {
  const t = text.replace(/<!-- workspace:gorevler -->[\s\S]*?<!-- \/workspace:gorevler -->/g, "");
  if (t.length <= STATUS_HEAD + STATUS_TAIL + 50) return t.trim();
  return `${t.slice(0, STATUS_HEAD).trim()}\n…\n${t.slice(-STATUS_TAIL).trim()}`;
}

/** Bitmiş işaretli satır: işaretli kutu, onay imi, üstü çizili ya da "bitti/tamam/yapıldı/onaylandı" (done/completed/approved). */
const FINISHED_LINE =
  /\[x\]|[✓✔☑✅]|~~.+~~|(^|[\s(:])(bitti|tamam(?:land[ıi])?|yap[ıi]ld[ıi]|onaylad[ıi]|onayland[ıi]|kapand[ıi]|çözüldü|done|completed|approved|closed|resolved)(?=$|[\s).,:;!])/i;

/** Kullanıcının elinde kalan işleri anlatan satırlar ("<ad> onayı", "<ad> bassın" …). */
export function userLines(text: string): string[] {
  const name = address().toLowerCase();
  return text
    .split(/\r?\n/)
    .filter(
      (l) =>
        l.toLowerCase().includes(name) &&
        !FINISHED_LINE.test(l) &&
        /(kalan|onay|karar|seç|bas[ıa]|basıp|dene|döndür|yükle|bekl|yorum|remaining|approv|decid|choose|print|try|return|upload|wait|comment|review)/i.test(
          l,
        ),
    )
    .map((l) =>
      l
        .replace(/^\s*[-*]\s*/, "")
        .trim()
        .slice(0, 300),
    )
    .slice(-8);
}

/** Bir deponun `since`tan beri main'e girenleri: sürüm notu varsa o, yoksa commit başlığı. */
export async function mainEntering(repo: string, since: Date): Promise<string[]> {
  try {
    const { stdout } = await run(
      "git",
      [
        "-C",
        repo,
        "log",
        "main",
        "--no-merges",
        `--since=${since.toISOString()}`,
        "--format=%s%x1f%b%x1e",
        "-n",
        "40",
      ],
      { timeout: 20_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
    );
    const out: string[] = [];
    for (const record of stdout.split("\x1e")) {
      const [topic, body = ""] = record.trim().split("\x1f");
      if (!topic) continue;
      const not = /^Surum-notu:\s*(.+)$/im.exec(body)?.[1]?.trim();
      out.push(not ?? topic.trim());
    }
    return out;
  } catch {
    return [];
  }
}

export async function collectSummaryData(
  db: Db,
  o: { profil: string; now?: Date; since?: Date },
): Promise<SummaryRaw> {
  const now = o.now ?? new Date();
  const since = o.since ?? new Date(now.getTime() - 24 * 3600_000);
  const profile = existsSync(o.profil) ? readFileSync(o.profil, "utf8") : "";
  const profileOrder = projectOrder(db.select().from(projects).all(), profilePriority(profile));
  const focusSlug = agendaFocus(db, now).project;
  const focusProject = profileOrder.find((p) => p.slug === focusSlug) ?? null;
  // Odak projesi başa: bitenler ve öneriler önce ondan gelir.
  const order = focusProject
    ? [focusProject, ...profileOrder.filter((p) => p !== focusProject)].map((p, i) => ({
        ...p,
        sira: i,
      }))
    : profileOrder;
  const name = new Map(order.map((p) => [p.slug, p.ad]));
  const ledger = topicLedger(db, now);
  const previous = lastLogSummary(db);
  const lang = uiLanguage(db);
  const general = pickText(lang, { en: "General", tr: "Genel" });

  const finished: string[] = [];
  for (const p of order)
    for (const s of await mainEntering(p.repoPath, since)) finished.push(`[${p.ad}] ${s}`);
  for (const k of db
    .select()
    .from(approvalCards)
    .where(and(eq(approvalCards.status, "onaylandi"), isNotNull(approvalCards.decidedAt)))
    .all())
    if (k.decidedAt && k.decidedAt >= since.toISOString())
      finished.push(`[${name.get(k.project ?? "") ?? k.project ?? general}] Approved: ${k.title}`);
  for (const q of db
    .select()
    .from(queueItems)
    .where(and(eq(queueItems.status, "bitti"), gte(queueItems.finishedAt, since.toISOString())))
    .all())
    finished.push(
      `[${name.get(q.projectId ?? "") ?? general}] Queue task done: ${q.text.slice(0, 160)}${q.summary ? ` — ${q.summary.slice(0, 160)}` : ""}`,
    );

  const approvals = approvalList(db).map((k) => ({
    text: k.title,
    source: `${name.get(k.project ?? "") ?? general} · ${pickText(lang, { en: "approval card", tr: "onay kartı" })} #${k.no}`,
    identity: `onay:${k.no}`,
  }));

  const openTasks = db
    .select()
    .from(queueItems)
    .where(inArray(queueItems.status, ["bekliyor", "suruyor", "onay_bekliyor"]))
    .all()
    .map((q) => `[${name.get(q.projectId ?? "") ?? general}] ${q.text.slice(0, 200)}`);

  return {
    tarih: localParts(now).date,
    projeler: order.map((p) => {
      const path = memoryPath(p.repoPath, MEMORY_FILES.status);
      const text = existsSync(path) ? readFileSync(path, "utf8") : "";
      return { ...p, durum: shortenStatus(text), userLines: userLines(text) };
    }),
    bitenler: finished.slice(0, 60),
    approvals: approvals,
    openTasks: openTasks,
    odak: focusProject ? { proje: focusProject.slug, ad: focusProject.ad } : null,
    closed: ledger
      .filter((k) => k.kind === "not" || k.kind === "oneri")
      .slice(0, 40)
      .map((k) => k.text),
    previousPending: (previous?.summary.pending ?? [])
      .filter((b) => !b.identity && !isTopicHidden(ledger, { kind: "not", text: b.text }))
      .map((b) => b.text),
  };
}

// ---------------------------------------------------------------- model

export function summaryPrompt(h: SummaryRaw, lang: UiLanguage = "en"): string {
  const projectSections = h.projeler
    .map(
      (p, i) =>
        `### ${i + 1}. ${p.ad} (project: ${p.slug})\n` +
        (p.userLines.length
          ? `Lines that may be waiting on ${address()}:\n${p.userLines.map((s) => `- ${s}`).join("\n")}\n`
          : "") +
        `Status note:\n${p.durum || "(no note)"}`,
    )
    .join("\n\n");
  const language = lang === "tr" ? "Turkish" : "English";
  return `Prepare a short summary of today (${h.tarih}) for ${address()}'s (${activeSetup().kullanici.unvan}) AI team.

## Finished yesterday (raw, technical)
${h.bitenler.length ? h.bitenler.map((s) => `- ${s}`).join("\n") : "(none)"}

## Open approval cards (they will be listed anyway, do not repeat them)
${h.approvals.length ? h.approvals.map((s) => `- ${s.text} (${s.source})`).join("\n") : "(none)"}

## Tasks waiting or running in the queue (do not suggest these)
${h.openTasks.length ? h.openTasks.map((s) => `- ${s}`).join("\n") : "(none)"}

## Closed topics (${address()} said "done" or postponed them: do NOT include them in waiting items or suggestions)
${h.closed.length ? h.closed.map((s) => `- ${s}`).join("\n") : "(none)"}

## Waiting items still open in the previous summary (if still open, write them with the SAME sentence; if done, drop them)
${h.previousPending.length ? h.previousPending.map((s) => `- ${s}`).join("\n") : "(none)"}

## Focus
${h.odak ? `${address()} is currently concentrating on the ${h.odak.ad} project (first in the list). Handle this project first in finished items and suggestions.` : "(no clear focus; follow the priority order)"}

## Projects (in priority order; 1 is the most important)
${projectSections}

## Task
Write only this JSON (no other text, no code block):
{"bitenler":["…"],"bekleyenler":[{"metin":"…","proje":"<slug>"}],"oneriler":[{"proje":"<slug>","baslik":"…","fayda":"…","buyukluk":"kucuk|orta|buyuk","gorev":"…"}]}

Rules:
- The card is shown to ${address()}: do not write the name, address them as "you" (e.g. "Your approval is awaited").
- Write in plain language, in the language ${address()} writes in (the interface language is currently ${language}). Do not write commit hashes, branch names, file paths, test counts or technical jargon.
- bitenler: gather yesterday's finished work into at most ${MAX_FINISHED} short lines; merge the parts of the same task into one line. Each line in the form "<Project>: <what was finished>", at most 14 words. Empty list if none.
- bekleyenler: only things in the status notes that ${address()} will do or decide and that still look open, at most ${MAX_BEKLEYEN} (e.g. print something and try it, approve a choice), each at most 16 words. Skip anything finished or old. Do not repeat approval cards.
- oneriler: 2–${MAX_SUGGESTION} concrete tasks the team can do today without asking ${address()}. Pick them from the open tasks in the status notes; no invented tasks. Follow the priority order: suggest from the top project first (at most 2 from the same project). Do not suggest work that needs ${address()}'s decision, handling hardware or spending money; do not suggest what is already in the queue.
  - baslik: at most 8 words. fayda: one line, what it gains for ${address()} (at most 15 words).
  - buyukluk: kucuk (a single one-to-two-hour piece), orta (half a day), buyuk (a day or more).
  - gorev: the task description to give the coordinator, 1–3 sentences; say which note it comes from and what the done criterion is.`;
}

export type SummaryQuery = (prompt: string) => Promise<string | null>;

const SUMMARY_SYSTEM =
  "You are an assistant that writes short, accurate summaries. You produce only the requested JSON; you do not invent information.";

/** Tek kısa model çağrısı (araç yok, oturum diske yazılmaz, abonelik kimliği). */
export function modelQuery(log: Logger, query: typeof sdkQuery = sdkQuery): SummaryQuery {
  return async (prompt) => {
    const ctrl = new AbortController();
    const time = setTimeout(() => ctrl.abort(), MODEL_TIMEOUT_MS);
    let text = "";
    try {
      if (query === sdkQuery && claudeBackend("oneshot") === "cli") {
        const answer = await cliText({
          model: MODEL_IDS.sonnet55,
          systemPrompt: SUMMARY_SYSTEM,
          prompt,
          env: terminalEnv(),
          name: "gunluk-ozet",
          abortSignal: ctrl.signal,
        });
        return answer || null;
      }
      const q = query({
        prompt: prompt,
        options: {
          model: MODEL_IDS.sonnet55,
          systemPrompt: SUMMARY_SYSTEM,
          thinking: { type: "disabled" },
          tools: [],
          settingSources: [],
          persistSession: false,
          abortController: ctrl,
          pathToClaudeCodeExecutable: sdkClaudeExecutable(),
          env: terminalEnv(),
          extraArgs: { "strict-mcp-config": null, name: "gunluk-ozet" },
        },
      });
      for await (const m of q as AsyncIterable<SDKMessage>) {
        if (m.type !== "assistant" || m.parent_tool_use_id) continue;
        for (const b of (m.message as { content?: { type?: string; text?: string }[] }).content ??
          [])
          if (b.type === "text") text += b.text ?? "";
      }
      return text.trim() || null;
    } catch (err) {
      log.warn({ hata: (err as Error).message }, "daily summary model did not respond");
      return null;
    } finally {
      clearTimeout(time);
    }
  };
}

/** Teknik iz temizliği: commit numarası, test sayısı, dosya yolu. */
export function simplify(s: string): string {
  return s
    .replace(/\s*\([^)]*(\b[0-9a-f]{7,40}\b|\d+\s*\/\s*\d+)[^)]*\)/g, "")
    .replace(/\(?\b[0-9a-f]{7,40}\b\)?/g, "")
    .replace(/\(?\b\d+\s*\/\s*\d+\s*(geçti|test|passed)?\)?/gi, "")
    .replace(/\b[\w.-]+\/[\w./-]+\.\w+\b/g, "")
    .replace(/`/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();
}

const SIZES: SuggestionSize[] = ["kucuk", "orta", "buyuk"];

/** Model cevabını doğrular; geçersiz proje ve alanlar atılır, öneriler öncelik sırasına dizilir. */
export function resolveAnswer(
  raw: string | null,
  h: SummaryRaw,
): { bitenler: string[]; bekleyenler: LogPending[]; oneriler: LogSuggestion[] } | null {
  if (!raw) return null;
  const json = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  const project = new Map(h.projeler.map((p) => [p.slug, p]));
  const str = (x: unknown, max: number) => (typeof x === "string" ? simplify(x).slice(0, max) : "");
  const finished = (Array.isArray(v.bitenler) ? v.bitenler : [])
    .map((x) => str(x, 200))
    .filter(Boolean)
    .slice(0, MAX_FINISHED);
  const pending = (Array.isArray(v.bekleyenler) ? v.bekleyenler : [])
    .flatMap((x: Record<string, unknown>) => {
      const text = str(x?.metin, 200);
      const p = project.get(String(x?.proje ?? ""));
      return text ? [{ text, source: p?.ad ?? "Genel" }] : [];
    })
    .slice(0, MAX_BEKLEYEN);
  const counter = new Map<string, number>();
  const suggestions = (Array.isArray(v.oneriler) ? v.oneriler : [])
    .flatMap((x: Record<string, unknown>, i: number) => {
      const p = project.get(String(x?.proje ?? ""));
      const title = str(x?.baslik, 80);
      const benefit = str(x?.fayda, 140);
      const task = typeof x?.gorev === "string" ? x.gorev.trim().slice(0, 1200) : "";
      const b = SIZES.includes(x?.buyukluk as SuggestionSize)
        ? (x.buyukluk as SuggestionSize)
        : "orta";
      if (!p || !title || !benefit || !task) return [];
      return [
        {
          id: `o${i + 1}`,
          project: p.slug,
          projectName: p.ad,
          title,
          benefit,
          magnitude: b,
          task: `[Daily summary suggestion · ${p.ad}] ${task}`,
          status: "bekliyor" as const,
          sira: p.sira,
        },
      ];
    })
    .sort((a, b) => a.sira - b.sira)
    .filter((o) => {
      const n = (counter.get(o.project) ?? 0) + 1;
      counter.set(o.project, n);
      return n <= 2;
    })
    .slice(0, MAX_SUGGESTION)
    .map(({ sira: _s, ...o }) => o);
  return { bitenler: finished, bekleyenler: pending, oneriler: suggestions };
}

/** Defterde kapalı/ertelenmiş bekleyen ve önerileri atar: ayıklama modele bırakılmaz. */
export function filterLedger(
  answer: NonNullable<ReturnType<typeof resolveAnswer>>,
  ledger: readonly TopicRecord[],
): NonNullable<ReturnType<typeof resolveAnswer>> {
  return {
    bitenler: answer.bitenler,
    bekleyenler: answer.bekleyenler.filter(
      (b) => !isTopicHidden(ledger, { kind: "not", text: b.text }),
    ),
    oneriler: answer.oneriler.filter(
      (o) => !isTopicHidden(ledger, { kind: "oneri", text: suggestionTopicText(o) }),
    ),
  };
}

/** Özet girdisinin parmak izi: tarih ve saat girmez; içerik aynıysa model çağrılmaz. */
export function summaryFingerprint(h: SummaryRaw): string {
  return fingerTrace([
    ...h.bitenler,
    "\u0001",
    ...h.approvals.map((o) => o.identity ?? o.text),
    "\u0001",
    ...h.openTasks,
    "\u0001",
    ...h.projeler.map((p) => `${p.slug}\u0002${p.durum}`),
    "\u0001",
    h.odak?.proje ?? "",
    "\u0001",
    ...h.closed,
  ]);
}

/** Model yoksa ya da bozuk cevap verdiyse: ham bitenlerden kısa liste, öneri yok. */
function backupFinished(h: SummaryRaw): string[] {
  return h.bitenler
    .map((s) => simplify(s.replace(/^\[([^\]]+)\]\s*/, "$1: ")))
    .slice(0, MAX_FINISHED);
}

// ---------------------------------------------------------------- kart

export function setupCard(
  h: SummaryRaw,
  answer: ReturnType<typeof resolveAnswer>,
  budget: LogSummary["budget"],
  now: Date,
  lang: UiLanguage = "en",
): LogSummaryItem {
  const pending = [...h.approvals, ...(answer?.bekleyenler ?? [])].slice(0, MAX_BEKLEYEN + 3);
  const suggestions = answer?.oneriler ?? [];
  const summary: LogSummary = {
    date: h.tarih,
    finished: answer ? answer.bitenler : backupFinished(h),
    pending: pending,
    suggestions: suggestions,
    budget: budget,
    ...(h.odak ? { focus: h.odak.ad } : {}),
    ...(answer
      ? suggestions.length
        ? {}
        : {
            warning: pickText(lang, {
              en: "No suitable open task was found for today.",
              tr: "Bugün için uygun açık iş bulunamadı.",
            }),
          }
      : {
          warning: pickText(lang, {
            en: "Suggestions could not be prepared; will try again tomorrow.",
            tr: "Öneriler hazırlanamadı; yarın yeniden denenecek.",
          }),
        }),
  };
  const parts = [
    suggestions.length
      ? pickText(lang, {
          en: `${suggestions.length} suggestion(s)`,
          tr: `${suggestions.length} öneri`,
        })
      : null,
    pending.length
      ? pickText(lang, {
          en: `${pending.length} decision(s) waiting`,
          tr: `${pending.length} karar bekliyor`,
        })
      : null,
    summary.finished.length
      ? pickText(lang, {
          en: `${summary.finished.length} task(s) finished yesterday`,
          tr: `dün ${summary.finished.length} iş bitti`,
        })
      : null,
  ].filter(Boolean);
  return {
    id: `gunluk-ozet-${h.tarih}`,
    time: now.toISOString(),
    kind: "gunluk_ozet",
    text:
      parts.join(" · ") ||
      pickText(lang, { en: "Nothing new for today", tr: "Bugün için yeni bir şey yok" }),
    summary: summary,
  };
}

/** yazildi: günün özeti · tazelendi: gün içi yenileme · degisiklik-yok: girdi aynı, model çağrılmadı. */
export type SummaryResult = "yazildi" | "tazelendi" | "degisiklik-yok";

export interface LogSummaryDependency {
  db: Db;
  profil: string;
  sorgu: SummaryQuery;
  log: Logger;
}

/** Dakikada bir çağrılır: zamanı geldiyse özeti yazar, değilse son kartın bütçesini tazeler. */
export class LogSummarizer {
  private busy = false;

  constructor(private readonly d: LogSummaryDependency) {}

  /** Girdiye (git + dosya okuma) son bakış zamanı. */
  private lastGlance = 0;

  async tick(now = new Date()): Promise<SummaryResult | null> {
    if (this.busy) return null;
    this.busy = true;
    try {
      this.refreshBudget(now);
      if (!isSummaryHourPassed(this.d.db, now)) return null;
      const trace = summaryTrace(this.d.db);
      const date = localParts(now).date;
      // Bugün ele alındıysa (yazıldı ya da "değişiklik yok") girdiye en çok 15 dakikada bir bakılır.
      const checkedToday = trace?.date === date || trace?.noChange === date;
      if (checkedToday && Math.abs(now.getTime() - this.lastGlance) < GLANCE_INTERVAL_MS)
        return null;
      this.lastGlance = now.getTime();
      return await this.evaluate(now);
    } finally {
      this.busy = false;
    }
  }

  private refreshBudget(now: Date): void {
    const son = lastLogSummary(this.d.db);
    const budget = budgetRefresh(this.d.db, now);
    if (!son || son.summary.stale) return;
    cardBudgetRefresh(this.d.db, son, budget);
  }

  /** Girdiyi toplar ve karar verir: yeni özet, gün içi tazeleme, "değişiklik yok" ya da bekleme. */
  private async evaluate(now: Date): Promise<SummaryResult | null> {
    const { db } = this.d;
    const trace = summaryTrace(db);
    const date = localParts(now).date;
    const previous = lastLogSummary(db);
    const previousTime = previous ? new Date(previous.time) : null;
    const day = 24 * 3600_000;
    // "Bitenler" penceresi: önceki karttan bu yana (en çok 3 gün geriye), kart yoksa son 24 saat.
    // Gün içi tazeleme sabahki pencereyi kullanır (sabah bitenler karttan düşmesin).
    const since =
      trace?.date === date && trace.window
        ? new Date(trace.window)
        : previousTime && now.getTime() - previousTime.getTime() < 3 * day
          ? previousTime
          : new Date(now.getTime() - day);
    const h = await collectSummaryData(db, { profil: this.d.profil, now, since });
    const inputTrace = summaryFingerprint(h);
    const decision = summaryDecision(
      trace,
      {
        date: date,
        trace: inputTrace,
        focus: h.odak?.proje ?? null,
        finished: h.bitenler.length,
        zamaniGeldi: true,
      },
      now,
    );
    if (decision === "bekle") return null;
    if (decision === "degisiklik-yok" && trace) {
      // Model çağrısı yok, yeni kart yok: önceki kart geçerli kalır.
      summaryTraceWrite(db, { ...trace, noChange: date });
      writeSetting(db, LOG_SUMMARY_LAST_DAY_KEY, date);
      this.d.log.info("daily summary: no change, model not called");
      return "degisiklik-yok";
    }
    const refresh = decision === "tazele";
    await this.write(now, h, {
      since,
      inputTrace: inputTrace,
      sayi: refresh ? (trace?.count ?? 1) + 1 : 1,
      bildir: !refresh,
    });
    return refresh ? "tazelendi" : "yazildi";
  }

  /** Özeti üretir (tek model çağrısı) ve kartı yazar. */
  async write(
    now = new Date(),
    ready?: SummaryRaw,
    o?: { since: Date; inputTrace: string; sayi: number; bildir: boolean },
  ): Promise<LogSummaryItem> {
    const { db } = this.d;
    const previous = lastLogSummary(db);
    const since = o?.since ?? new Date(now.getTime() - 24 * 3600_000);
    const h = ready ?? (await collectSummaryData(db, { profil: this.d.profil, now, since }));
    const raw = resolveAnswer(await this.d.sorgu(summaryPrompt(h, uiLanguage(db))), h);
    const answer = raw ? filterLedger(raw, topicLedger(db, now)) : null;
    const fresh = setupCard(h, answer, budgetRefresh(db, now), now, uiLanguage(db));
    // Gün içi tazeleme: başlatılmış öneriler kartta kalır (kuyruk numarasıyla).
    const started =
      previous?.id === fresh.id
        ? previous.summary.suggestions.filter((x) => x.status === "baslatildi")
        : [];
    const card: LogSummaryItem = started.length
      ? {
          ...fresh,
          summary: {
            ...fresh.summary,
            suggestions: [
              ...started,
              ...fresh.summary.suggestions
                .filter((x) => !started.some((b) => b.title === x.title))
                .map((x, i) => ({ ...x, id: `t${i + 1}` })),
            ],
          },
        }
      : fresh;
    if (previous && previous.id !== card.id && !previous.summary.stale) {
      const closed: LogSummaryItem = { ...previous, summary: { ...previous.summary, stale: true } };
      logSummarySave(db, closed);
    }
    logSummarySave(db, card);
    if (o?.bildir ?? true)
      db.insert(chatMessages)
        .values({
          role: "bildirim",
          status: "tamam",
          content: `${LOG_SUMMARY_NOTIFICATION}\n${notificationText(card.summary, uiLanguage(db))}`,
          actions: [],
        })
        .run();
    writeSetting(db, LOG_SUMMARY_LAST_DAY_KEY, h.tarih);
    summaryTraceWrite(db, {
      date: h.tarih,
      // Model cevap vermediyse iz boş kalır: ertesi gün girdi aynı olsa da yeniden denenir.
      trace: raw ? (o?.inputTrace ?? summaryFingerprint(h)) : "",
      count: o?.sayi ?? 1,
      time: now.toISOString(),
      focus: h.odak?.proje ?? null,
      finished: h.bitenler.length,
      window: since.toISOString(),
    });
    this.d.log.info(
      { oneri: card.summary.suggestions.length, bekleyen: card.summary.pending.length },
      "daily summary written",
    );
    return card;
  }
}

/** Telefon bildiriminin tek satırı. */
export function notificationText(o: LogSummary, lang: UiLanguage = "en"): string {
  const first = o.suggestions[0];
  const part = [
    o.suggestions.length
      ? pickText(lang, {
          en: `${o.suggestions.length} suggestion(s)`,
          tr: `${o.suggestions.length} öneri`,
        })
      : null,
    o.pending.length
      ? pickText(lang, {
          en: `${o.pending.length} decision(s) waiting`,
          tr: `${o.pending.length} karar bekliyor`,
        })
      : null,
  ].filter(Boolean);
  return `${part.join(", ") || pickText(lang, { en: "No new suggestions", tr: "Yeni öneri yok" })}${first ? ` · ${first.projectName}: ${first.title}` : ""}`;
}
