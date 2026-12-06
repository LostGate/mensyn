// SDK mesajlarını koordinatör sohbeti öğelerine çevirir (saf; DB ve ağ yok). Akışta asistan metni
// `parca` olarak gelir; tamamlanınca aynı kimlikle tam öğe. Araç çağrısı tek satır özet, sonucu
// geldiğinde aynı öğe güncellenir. Ekipten gelen mesaj (SendMessage) "ekip" öğesi olur.
import { randomUUID } from "node:crypto";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ChatItem } from "@workspace/shared";
import { TODO_TOOLS } from "./todos";

export type ChatEvent =
  | { k: "oge"; oge: ChatItem }
  | { k: "parca"; id: string; metin: string }
  | { k: "durum"; calisiyor: boolean; eylem?: string }
  | { k: "oturum"; id: string }
  /** Araç çağrısı başladı / sonuçlandı (ekip etkinliği için ham girdiyle). */
  | { k: "arac"; id: string; ad: string; input: Record<string, unknown>; zaman: string }
  /** Sonuç; gizli araçta (soru, yapılacaklar) ad, girdi ve sonuç metni de gelir. */
  | {
      k: "arac_bitti";
      id: string;
      gizli?: { ad: string; input: Record<string, unknown>; sonuc: string; hata: boolean };
    };

/** Sohbette araç satırı olarak görünmeyen araçlar: kendi kartları/listeleri var ya da iç araç. */
export const HIDDEN_TOOLS = new Set([
  "AskUserQuestion",
  "ToolSearch",
  "mcp__workspace__sonuc_goster",
  ...TODO_TOOLS,
]);

type ToolItem = Extract<ChatItem, { kind: "arac" }>;

const DETAIL_MAX = 4000;
const SUMMARY_MAX = 160;

function shorten(s: string, max: number): string {
  const single = s.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Araç girdisinden tek satırlık özet. */
export function toolSummary(name: string, input: Record<string, unknown>): string {
  const first = (s: string) => s.split(/\r?\n/)[0] ?? "";
  switch (name) {
    case "Bash":
    case "PowerShell":
      return shorten(str(input.description) || first(str(input.command)), SUMMARY_MAX);
    case "Read":
    case "Write":
    case "Edit":
    case "NotebookEdit":
      return shorten(str(input.file_path) || str(input.notebook_path), SUMMARY_MAX);
    case "Glob":
    case "Grep":
      return shorten(str(input.pattern), SUMMARY_MAX);
    case "WebFetch":
      return shorten(str(input.url), SUMMARY_MAX);
    case "WebSearch":
      return shorten(str(input.query), SUMMARY_MAX);
    case "SendMessage":
      return shorten(
        `@${str(input.to)}: ${str(input.summary) || first(str(input.message))}`,
        SUMMARY_MAX,
      );
    case "Agent":
    case "Task":
      return shorten(str(input.description) || first(str(input.prompt)), SUMMARY_MAX);
    case "Skill":
      return shorten(str(input.skill), SUMMARY_MAX);
    default: {
      const firstValue = Object.values(input).find((v) => typeof v === "string") as
        string | undefined;
      return shorten(firstValue ?? "", SUMMARY_MAX);
    }
  }
}

function detail(input: unknown): string {
  const s = typeof input === "string" ? input : JSON.stringify(input, null, 2);
  return s.length > DETAIL_MAX ? `${s.slice(0, DETAIL_MAX)}\n…` : s;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b: { type?: string; text?: string }) => (b.type === "text" ? (b.text ?? "") : ""))
    .join("");
}

/** `<cross-session-message from-name="arge" ...>metin</cross-session-message>` → { kimden, metin }. */
export function teamMessage(text: string): { from: string; text: string } | null {
  const m = /<cross-session-message\b([^>]*)>([\s\S]*?)<\/cross-session-message>/.exec(text);
  if (!m) return null;
  const attrs = m[1] ?? "";
  const sender = /from-name="([^"]*)"/.exec(attrs)?.[1] ?? /from="([^"]*)"/.exec(attrs)?.[1] ?? "?";
  return { from: sender, text: (m[2] ?? "").trim() };
}

export class ChatConverter {
  /** Akışta açık metin ve düşünme blokları: blok sırası → öğe. */
  private readonly flowing = new Map<
    number,
    { id: string; metin: string; zaman: string; tur: "asistan" | "dusunme"; head: number }
  >();
  /** Akışla gelen mesaj kimlikleri: tam `assistant` mesajındaki metin tekrar eklenmez. */
  private readonly streaming = new Set<string>();
  private readonly araclar = new Map<string, ToolItem>();
  private readonly hiddenTools = new Map<string, { ad: string; input: Record<string, unknown> }>();

  constructor(
    private readonly newId: () => string = randomUUID,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private zaman(): string {
    return this.now().toISOString();
  }

  convert(msg: SDKMessage): ChatEvent[] {
    // Alt ajan akışı sohbete yansımaz (yalnızca üst düzey araç çağrısı görünür).
    if ("parent_tool_use_id" in msg && msg.parent_tool_use_id) return [];
    switch (msg.type) {
      case "stream_event":
        return this.akis(msg.event as unknown as FlowEvent);
      case "assistant":
        return this.assistant(msg.message as unknown as { id?: string; content?: unknown[] });
      case "user":
        return this.kullanici(msg);
      case "system":
        if (msg.subtype === "init") return [{ k: "oturum", id: msg.session_id }];
        if (msg.subtype === "session_state_changed") {
          const state = (msg as { state?: string }).state;
          return [{ k: "durum", calisiyor: state !== "idle" }];
        }
        return [];
      case "result": {
        const out: ChatEvent[] = [{ k: "durum", calisiyor: false }];
        if (msg.subtype !== "success") {
          out.push({
            k: "oge",
            oge: {
              id: this.newId(),
              at: this.zaman(),
              kind: "sistem",
              text: `Reply could not be completed (${msg.subtype}).`,
            },
          });
        }
        return out;
      }
      default:
        return [];
    }
  }

  private akis(e: FlowEvent): ChatEvent[] {
    switch (e.type) {
      case "message_start":
        if (e.message?.id) this.streaming.add(e.message.id);
        return [{ k: "durum", calisiyor: true }];
      case "content_block_start": {
        const block = e.content_block;
        if (block?.type === "text" || block?.type === "thinking") {
          const turn = block.type === "text" ? "asistan" : "dusunme";
          const item = {
            id: this.newId(),
            metin: (turn === "asistan" ? block.text : block.thinking) ?? "",
            zaman: this.zaman(),
            tur: turn,
            head: this.now().getTime(),
          } as const;
          this.flowing.set(e.index ?? 0, item);
          return [
            ...(turn === "dusunme"
              ? [{ k: "durum", calisiyor: true, eylem: "Düşünüyor" } as const]
              : []),
            {
              k: "oge",
              oge: { id: item.id, at: item.zaman, kind: turn, text: item.metin, done: false },
            },
          ];
        }
        if (block?.type === "tool_use" && block.name) {
          return [{ k: "durum", calisiyor: true, eylem: block.name }];
        }
        return [];
      }
      case "content_block_delta": {
        const item = this.flowing.get(e.index ?? 0);
        const part =
          item?.tur === "asistan" && e.delta?.type === "text_delta"
            ? e.delta.text
            : item?.tur === "dusunme" && e.delta?.type === "thinking_delta"
              ? e.delta.thinking
              : undefined;
        if (!item || !part) return [];
        item.metin += part;
        return [{ k: "parca", id: item.id, metin: part }];
      }
      case "content_block_stop": {
        const item = this.flowing.get(e.index ?? 0);
        if (!item) return [];
        this.flowing.delete(e.index ?? 0);
        const common = { id: item.id, at: item.zaman, text: item.metin, done: true };
        if (item.tur === "asistan") return [{ k: "oge", oge: { ...common, kind: "asistan" } }];
        const second = Math.round((this.now().getTime() - item.head) / 100) / 10;
        return [
          { k: "oge", oge: { ...common, kind: "dusunme", seconds: second } },
          { k: "durum", calisiyor: true },
        ];
      }
      default:
        return [];
    }
  }

  private assistant(message: { id?: string; content?: unknown[] }): ChatEvent[] {
    const out: ChatEvent[] = [];
    const streaming = message.id !== undefined && this.streaming.has(message.id);
    for (const raw of message.content ?? []) {
      const b = raw as {
        type?: string;
        text?: string;
        thinking?: string;
        id?: string;
        name?: string;
        input?: unknown;
      };
      if (b.type === "thinking" && !streaming && b.thinking?.trim()) {
        out.push({
          k: "oge",
          oge: {
            id: this.newId(),
            at: this.zaman(),
            kind: "dusunme",
            text: b.thinking,
            done: true,
          },
        });
      } else if (b.type === "text" && !streaming && b.text?.trim()) {
        out.push({
          k: "oge",
          oge: {
            id: this.newId(),
            at: this.zaman(),
            kind: "asistan",
            text: b.text,
            done: true,
          },
        });
      } else if (b.type === "tool_use" && b.id && b.name) {
        const input = (b.input ?? {}) as Record<string, unknown>;
        if (HIDDEN_TOOLS.has(b.name)) {
          this.hiddenTools.set(b.id, { ad: b.name, input: input });
          out.push({ k: "arac", id: b.id, ad: b.name, input: input, zaman: this.zaman() });
          continue;
        }
        const item: ToolItem = {
          id: `arac-${b.id}`,
          at: this.zaman(),
          kind: "arac",
          name: b.name,
          summary: toolSummary(b.name, input),
          text: "",
          detail: detail(input),
        };
        this.araclar.set(b.id, item);
        out.push({ k: "oge", oge: item });
        out.push({ k: "arac", id: b.id, ad: b.name, input: input, zaman: item.at });
      }
    }
    return out;
  }

  private kullanici(msg: Extract<SDKMessage, { type: "user" }>): ChatEvent[] {
    const origin = (
      msg as { origin?: { kind?: string; name?: string; from?: string; body?: string } }
    ).origin;
    const content = (msg.message as { content?: unknown }).content;
    const text = textOf(content);
    if (origin?.kind === "peer") {
      const wrapped = teamMessage(text);
      return [
        {
          k: "oge",
          oge: {
            id: this.newId(),
            at: this.zaman(),
            kind: "ekip",
            from: origin.name || wrapped?.from || origin.from || "?",
            text: origin.body || wrapped?.text || text,
          },
        },
      ];
    }
    const wrapped = teamMessage(text);
    if (wrapped) {
      return [
        {
          k: "oge",
          oge: { id: this.newId(), at: this.zaman(), kind: "ekip", ...wrapped },
        },
      ];
    }
    if (!Array.isArray(content)) return [];
    const out: ChatEvent[] = [];
    for (const raw of content) {
      const b = raw as {
        type?: string;
        tool_use_id?: string;
        is_error?: boolean;
        content?: unknown;
      };
      if (b.type !== "tool_result" || !b.tool_use_id) continue;
      const hidden = this.hiddenTools.get(b.tool_use_id);
      if (hidden) {
        this.hiddenTools.delete(b.tool_use_id);
        const result = textOf(b.content) || (typeof b.content === "string" ? b.content : "");
        out.push({
          k: "arac_bitti",
          id: b.tool_use_id,
          gizli: { ...hidden, sonuc: result, hata: b.is_error === true },
        });
        continue;
      }
      const tool = this.araclar.get(b.tool_use_id);
      if (!tool) continue;
      this.araclar.delete(b.tool_use_id);
      const result = textOf(b.content) || (typeof b.content === "string" ? b.content : "");
      const current: ToolItem = {
        ...tool,
        ...(b.is_error ? { error: true } : {}),
        detail: detail(`${tool.detail ?? ""}\n\n— sonuç —\n${result}`.trim()),
      };
      out.push({ k: "oge", oge: current }, { k: "arac_bitti", id: b.tool_use_id });
    }
    return out;
  }
}

interface FlowEvent {
  type: string;
  index?: number;
  message?: { id?: string };
  content_block?: { type?: string; text?: string; thinking?: string; name?: string };
  delta?: { type?: string; text?: string; thinking?: string };
}
