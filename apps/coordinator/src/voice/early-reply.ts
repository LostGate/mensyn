// Sesli mod ön cevabı: söz yazıya dönünce Haiku 4.5, koordinatörden bağımsız olarak 2–5 kelimelik
// doğal bir karşılık üretir ("Hemen bakıyorum."); asıl cevap gelene kadar sessizlik kalmasın.
// Tek bir sıcak oturum (akış girdili) açık tutulur: araç yok, ayar dosyası yok, oturum diske
// yazılmaz. Abonelik kimliği kullanılır (API anahtarı değil). Arka uç: Agent SDK ya da kurulu
// `claude` (bkz. claude/backend.ts, alan "voice").
import { query as sdkQuery, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { MODEL_IDS } from "@workspace/shared";
import type { Logger } from "../logger";
import type { Orientation } from "./sentence";
import { sdkClaudeExecutable, terminalEnv } from "../team/terminals";
import { claudeBackend } from "../claude/backend";
import { claudeExitExpected } from "../claude/expected-exit";
import { openClaude, type CliOptions } from "../claude/cli-process";

/** Ön cevap Haiku oturumunun adı (oturumlar arası listede görünür). */
export const EARLY_REPLY_SESSION_NAME = "on-cevap";

/** Takip penceresi dışındaki sözün başına eklenen işaret. */
export const OUTSIDE_WINDOW = "[Outside the follow-up window]";

export const EARLY_REPLY_INSTRUCTION =
  "You are the instant-reply voice of a voice assistant. The moment the user finishes speaking, while the " +
  "real answer is being prepared, you write a natural 2-5 word acknowledgement in the language the user " +
  "spoke in (Turkish or English). Turkish examples: " +
  '"Hemen bakıyorum.", "Tamam, anladım.", "Bir saniye, kontrol ediyorum.", "Hemen hallediyorum.", ' +
  '"Güzel soru, düşünüyorum.". English examples: "On it.", "Okay, got it.", "One second, checking.", ' +
  '"Good question, thinking.". Pick the one that fits the request. Never give information, answer the ' +
  "question, guess or make things up; do not say names, numbers or dates. Write only the acknowledgement, " +
  "nothing else. An instant reply is only needed when there will really be a wait: write one for requests " +
  "that need work, research, files or a check. For greetings, thanks, short chat or simple questions that " +
  "can be answered immediately, write only YOK. " +
  "If the speech seems not to be addressed to the assistant (talking to someone else, background sound) or " +
  "is half-finished and meaningless, also write only YOK. " +
  `If the message starts with "${OUTSIDE_WINDOW}", the speech came a long time after the assistant's last ` +
  "reply and was most likely said to someone else in the room: write an acknowledgement only if it clearly " +
  "addresses the assistant (calls it or clearly asks it for something); looking like a continuation of the " +
  "earlier conversation is not enough; if you are not sure, write only YOK.";

/** Haiku'nun "ön cevaba gerek yok" karşılığı. */
const NO_NEED = /^yok\.?$/i;

const TIMEOUT_MS = 2500;
/** Bağlam şişmesin: bu kadar turdan sonra oturum yenilenir. */
export const TUR_SINIRI = 40;
const MAX_WORD = 6;

/** İki arka ucun ortak yüzü: mesaj akışı, tur gönderme, kapatma. */
interface Session {
  messages: AsyncIterable<{ type: string }>;
  send(text: string): void;
  close(): void;
}

/** Kurulu `claude` sürecini açan işlev (testte sahtesi verilir). */
export type CliOpener = (options: CliOptions) => AsyncIterable<{ type: string }> & {
  send(content: string): void;
  close(): void;
};

interface Bekleyen {
  no: number;
  resolve: (text: string | null) => void;
}

/** Karşılık 2–6 kelime, tek satır; değilse kullanılmaz. */
export function clearEarlyReply(text: string): string | null {
  const single = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, "")
    .trim();
  if (!single || NO_NEED.test(single) || /\d/.test(single)) return null;
  const word = single.split(" ").length;
  if (word > MAX_WORD) return null;
  return /[.!?…]$/.test(single) ? single : `${single}.`;
}

/** Haiku'ya giden metin: pencere dışındaki söz işaretlenir (aynı "emin değilsen sessiz" kuralı). */
export function earlyReplyRequest(word: string, orientation: Orientation): string {
  return orientation === "disi" ? `${OUTSIDE_WINDOW} ${word}` : word;
}

export class EarlyResponder {
  private session: Session | null = null;
  private sira: Bekleyen[] = [];
  private next = 0;
  private tur = 0;

  constructor(
    private readonly log: Logger,
    private readonly query: typeof sdkQuery = sdkQuery,
    private readonly openCli: CliOpener = openClaude,
  ) {}

  /** Oturumu önceden açar (ilk turda açılış beklenmesin). */
  isit(): void {
    if (!this.session) this.open();
  }

  private open(): void {
    // Enjekte edilmiş sorgu (test) her zaman kullanılır; yoksa arka uç bayrağı karar verir.
    const cli = this.query === sdkQuery && claudeBackend("voice") === "cli";
    let session: Session;
    try {
      session = cli ? this.openCliSession() : this.openSdkSession();
    } catch (err) {
      // Kurulu claude bulunamadı ya da süreç açılamadı: ön cevap sessizce atlanır.
      this.log.warn({ hata: (err as Error).message }, "instant-reply session could not be opened");
      return;
    }
    this.session = session;
    this.tur = 0;
    void this.consume(session);
  }

  private openSdkSession(): Session {
    const bekleyen: SDKUserMessage[] = [];
    let wake: (() => void) | null = null;
    let done = false;
    const flow = (async function* () {
      for (;;) {
        const m = bekleyen.shift();
        if (m) {
          yield m;
          continue;
        }
        if (done) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    })();
    const q = this.query({
      prompt: flow,
      options: {
        model: MODEL_IDS.haiku,
        systemPrompt: EARLY_REPLY_INSTRUCTION,
        // Düşünme açıkken tur 5–8 sn sürüyor; kapalıyken ~1 sn.
        thinking: { type: "disabled" },
        tools: [],
        settingSources: [],
        persistSession: false,
        pathToClaudeCodeExecutable: sdkClaudeExecutable(),
        env: terminalEnv(),
        // Oturumlar arası listede ("ListAgents") adsız "coordinator-xx" diye görünmesin; aracı yok,
        // kimseye yazamaz ve gelen mesajla bir şey yapamaz.
        extraArgs: { "strict-mcp-config": null, name: EARLY_REPLY_SESSION_NAME },
      },
    });
    return {
      messages: q as AsyncIterable<{ type: string }>,
      send: (text) => {
        bekleyen.push({
          type: "user",
          message: { role: "user", content: text },
          parent_tool_use_id: null,
        } as SDKUserMessage);
        wake?.();
      },
      close: () => {
        done = true;
        wake?.();
        q.close();
      },
    };
  }

  /** Aynı ayarlar kurulu `claude` ile: hazır bekleyen akış süreci (başka MCP zaten yüklenmez). */
  private openCliSession(): Session {
    const proc = this.openCli({
      cwd: process.cwd(),
      env: terminalEnv(),
      model: MODEL_IDS.haiku,
      systemPrompt: EARLY_REPLY_INSTRUCTION,
      thinkingOff: true,
      tools: [],
      settingSources: [],
      name: EARLY_REPLY_SESSION_NAME,
    });
    return { messages: proc, send: (text) => proc.send(text), close: () => proc.close() };
  }

  private async consume(session: Session): Promise<void> {
    let text = "";
    try {
      for await (const raw of session.messages) {
        const m = raw as {
          type: string;
          parent_tool_use_id?: string | null;
          message?: { content?: { type?: string; text?: string }[] };
        };
        if (m.type === "assistant" && !m.parent_tool_use_id) {
          for (const b of m.message?.content ?? []) {
            if (b.type === "text") text += b.text ?? "";
          }
        } else if (m.type === "result") {
          const b = this.sira.shift();
          b?.resolve(clearEarlyReply(text));
          text = "";
          // Tur sınırı dolduysa yenisi arka planda açılır: sıradaki söz soğuk açılışı beklemesin.
          if (this.session === session && this.tur >= TUR_SINIRI && this.sira.length === 0) {
            this.kapat();
            this.open();
            return;
          }
        }
      }
    } catch (err) {
      const hata = (err as Error).message;
      if (claudeExitExpected())
        this.log.info({ hata, beklenen: true }, "instant-reply session closed");
      else this.log.warn({ hata }, "instant-reply session closed");
    }
    if (this.session === session) {
      this.session = null;
      for (const b of this.sira.splice(0)) b.resolve(null);
    }
  }

  /** Söze karşılık üretir; süre dolarsa ya da hata olursa null. */
  generate(word: string, orientation: Orientation = "pencere"): Promise<string | null> {
    if (!this.session || this.tur >= TUR_SINIRI) {
      this.kapat();
      this.open();
    }
    const session = this.session;
    if (!session) return Promise.resolve(null);
    this.tur++;
    const no = ++this.next;
    return new Promise<string | null>((resolve) => {
      let done = false;
      const settle = (m: string | null) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        resolve(m);
      };
      // Geç gelen cevap sıradaki isteğe karışmasın: kayıt sırada kalır, yalnızca beklenmez.
      const t = setTimeout(() => settle(null), TIMEOUT_MS);
      this.sira.push({ no, resolve: settle });
      session.send(earlyReplyRequest(word, orientation));
    });
  }

  kapat(): void {
    const session = this.session;
    this.session = null;
    for (const b of this.sira.splice(0)) b.resolve(null);
    session?.close();
  }
}
