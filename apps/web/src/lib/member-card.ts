// Ofis üye kartı verisinin saf kısmı: Claude Code oturum kaydı (JSONL) satırlarından zaman damgalı
// olaylar, etkinlik zamanları ve teslim klasörüne yazılan dosyalar; aktif çalışma süresi ve zaman
// çizelgesi. Dosya/git erişimi uye-karti-veri.ts'te.
import { teamLibText } from "./strings-lib";

export type EventType = "is" | "duzenle" | "yaz" | "komut" | "mesaj" | "arama" | "ajan" | "teslim";

export interface Event {
  tur: EventType;
  /** Tek satır açıklama. */
  metin: string;
  zaman: number;
}

export interface RecordSummary {
  olaylar: Event[];
  /** Kullanıcı/asistan satırlarının zamanları (aktif süre için). */
  zamanlar: number[];
  /** Write ile yazılan dosya yolları (teslim eşlemesi için). */
  yazilanlar: string[];
}

export const EMPTY_SUMMARY: RecordSummary = { olaylar: [], zamanlar: [], yazilanlar: [] };

/** İki etkinlik arası bu süreden kısaysa çalışılıyordu sayılır. */
export const GAP_MS = 5 * 60_000;
export const DAY_MS = 24 * 60 * 60_000;

const short = (s: string, n = 90) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

const fileName = (p: unknown) =>
  typeof p === "string" ? (p.split(/[\\/]/).filter(Boolean).at(-1) ?? p) : "";

interface ToolCall {
  type?: string;
  name?: string;
  input?: Record<string, unknown>;
}

/** Araç çağrısından olay (okuma/arama gibi gürültü atlanır). */
export function toolEvent(a: ToolCall, time: number): Event | null {
  const g = a.input ?? {};
  const s = (k: string) => (typeof g[k] === "string" ? (g[k] as string) : "");
  switch (a.name) {
    case "Edit":
    case "MultiEdit":
      return { tur: "duzenle", metin: teamLibText.fileEdited(fileName(g.file_path)), zaman: time };
    case "Write":
      return { tur: "yaz", metin: teamLibText.fileWritten(fileName(g.file_path)), zaman: time };
    case "Bash":
    case "PowerShell": {
      const m = s("description") || s("command");
      return m ? { tur: "komut", metin: short(m), zaman: time } : null;
    }
    case "SendMessage": {
      const recipient = s("to");
      const summary = s("summary") || s("message").split("\n")[0] || "";
      const name = /^[a-z0-9-]+$/i.test(recipient) ? `@${recipient}` : teamLibText.ekip;
      return { tur: "mesaj", metin: short(`${name}: ${summary}`), zaman: time };
    }
    case "WebSearch":
      return s("query")
        ? { tur: "arama", metin: short(teamLibText.research(s("query"))), zaman: time }
        : null;
    case "WebFetch":
      return s("url")
        ? {
            tur: "arama",
            metin: short(teamLibText.kaynak(s("url").replace(/^https?:\/\//, ""))),
            zaman: time,
          }
        : null;
    case "Agent":
    case "Task":
      return s("description")
        ? { tur: "ajan", metin: short(teamLibText.subAgent(s("description"))), zaman: time }
        : null;
    default:
      return null;
  }
}

const INCOMING =
  /<cross-session-message[^>]*from-name="([^"]+)"[^>]*>\s*([\s\S]*?)<\/cross-session-message>/;

/** Kullanıcı satırından gelen iş: başka bir terminalin mesajı ya da Direktör'ün yazdığı. */
function incomingTask(content: unknown, time: number): Event | null {
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .map((c: { type?: string; text?: string }) =>
              c?.type === "text" ? (c.text ?? "") : "",
            )
            .join("\n")
        : "";
  const m = INCOMING.exec(text);
  if (m) {
    const first = m[2]!.split("\n").find((l) => l.trim()) ?? "";
    return { tur: "is", metin: short(`@${m[1]}: ${first}`), zaman: time };
  }
  return null;
}

/** JSONL satırlarını özetler; bozuk/ilgisiz satırlar atlanır. */
export function recordSummary(lines: Iterable<string>): RecordSummary {
  const out: RecordSummary = { olaylar: [], zamanlar: [], yazilanlar: [] };
  for (const line of lines) {
    if (!line.includes('"timestamp"')) continue;
    let k: {
      type?: string;
      timestamp?: string;
      isSidechain?: boolean;
      message?: { content?: unknown };
    };
    try {
      k = JSON.parse(line) as typeof k;
    } catch {
      continue;
    }
    if (k.isSidechain) continue;
    const time = Date.parse(k.timestamp ?? "");
    if (Number.isNaN(time)) continue;
    if (k.type !== "assistant" && k.type !== "user") continue;
    out.zamanlar.push(time);
    const content = k.message?.content;
    if (k.type === "user") {
      const o = incomingTask(content, time);
      if (o) out.olaylar.push(o);
      continue;
    }
    if (!Array.isArray(content)) continue;
    for (const c of content as ToolCall[]) {
      if (c?.type !== "tool_use") continue;
      const o = toolEvent(c, time);
      if (o) out.olaylar.push(o);
      if (c.name === "Write" && typeof c.input?.file_path === "string")
        out.yazilanlar.push(c.input.file_path);
    }
  }
  return out;
}

export function mergeSummary(a: RecordSummary, b: RecordSummary): RecordSummary {
  return {
    olaylar: [...a.olaylar, ...b.olaylar],
    zamanlar: [...a.zamanlar, ...b.zamanlar],
    yazilanlar: [...a.yazilanlar, ...b.yazilanlar],
  };
}

/**
 * [bas, bit) aralığındaki aktif süre: ardışık etkinlikler arası BOSLUK_MS'den kısa boşluklar
 * toplanır (uzun boşluk = ara verildi).
 */
export function activeDuration(times: number[], start: number, bit: number): number {
  const z = times.filter((t) => t >= start && t < bit).sort((a, b) => a - b);
  let total = 0;
  for (let i = 1; i < z.length; i++) {
    const d = z[i]! - z[i - 1]!;
    if (d <= GAP_MS) total += d;
  }
  return total;
}

/** Yerel gün başı (ms). */
export function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Son `gun` günün (bugün dahil, eskiden yeniye) günlük aktif süreleri (ms). */
export function dailyDuration(times: number[], now: number, day = 7): number[] {
  const today = dayStart(now);
  return Array.from({ length: day }, (_, i) => {
    const start = dayStart(today - (day - 1 - i) * DAY_MS + DAY_MS / 2);
    const bit = dayStart(start + DAY_MS + DAY_MS / 2);
    return activeDuration(times, start, bit);
  });
}

/**
 * Zaman çizelgesi: en yeni `n` olay; art arda aynı türde ve aynı metinli olaylar (ör. aynı dosyaya
 * peş peşe düzenleme) tek satırda toplanır.
 */
export function timeline(events: Event[], n = 8): (Event & { adet: number })[] {
  const ordered = [...events].sort((a, b) => b.zaman - a.zaman);
  const out: (Event & { adet: number })[] = [];
  for (const o of ordered) {
    const last = out.at(-1);
    if (last && last.tur === o.tur && last.metin === o.metin) {
      last.adet++;
      continue;
    }
    out.push({ ...o, adet: 1 });
    if (out.length >= n) break;
  }
  return out;
}

/** Ms süreyi "3 sa 20 dk" / "45 dk" / "—" biçiminde. */
export function durationText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes <= 0) return "0 dk";
  if (minutes < 60) return `${minutes} dk`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining ? `${hours} sa ${remaining} dk` : `${hours} sa`;
}
