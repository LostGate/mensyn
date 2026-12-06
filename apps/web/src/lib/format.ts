// Tarih/süre biçimlendirme; dil o anki arayüz dilinden (lib/dil.ts). Sunucuda istek anına göre hesaplanır.
import { activeLanguage, select, local } from "./language";

const rtfCache = new Map<string, Intl.RelativeTimeFormat>();
function rtf(): Intl.RelativeTimeFormat {
  const y = local();
  let f = rtfCache.get(y);
  if (!f) {
    f = new Intl.RelativeTimeFormat(y, { numeric: "auto" });
    rtfCache.set(y, f);
  }
  return f;
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  if (abs < 45_000) return select("az önce", "just now");
  if (abs < 3_600_000) return rtf().format(Math.round(diff / 60_000), "minute");
  if (abs < 86_400_000) return rtf().format(Math.round(diff / 3_600_000), "hour");
  return rtf().format(Math.round(diff / 86_400_000), "day");
}

/** Saat: iki dilde de 24 saat (ekip çizelgeleri ve terminal saatleriyle aynı). */
export function clockTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString(local(), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(local(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export function elapsed(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  const tr = activeLanguage() === "tr";
  if (s < 60) return tr ? `${s} sn` : `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return tr ? `${m} dk` : `${m}m`;
  const h = Math.floor(m / 60);
  return tr ? `${h} sa ${m % 60} dk` : `${h}h ${m % 60}m`;
}

/** Uzun adım özetinden kısa bir özet: "Adım N tamamlandı:" önekini atar, ilk cümle(ler)i alır. */
export function brief(text: string, max = 240): string {
  const clean = text
    .replace(/^(Adım \d+ tamamlandı[.:]\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean;
  // Cümle sonu: noktalama + boşluk (dosya adlarındaki noktalar bölmez).
  const sentences = clean.split(/(?<=[.!?])\s+/);
  let out = "";
  for (const s of sentences) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > max) break;
    out = next;
  }
  if (!out) out = clean.slice(0, max).replace(/\s+\S*$/, "");
  return `${out} …`;
}

/** `git diff --stat` çıktısını dosya satırlarına ayırır. */
export interface DiffStatLine {
  file: string;
  changes: number;
  plus: number;
  minus: number;
  binary: boolean;
}

export function parseDiffStat(stat: string | null | undefined): {
  files: DiffStatLine[];
  summary: string;
} {
  if (!stat) return { files: [], summary: "" };
  const lines = stat.split(/\r?\n/).filter((l) => l.trim());
  const files: DiffStatLine[] = [];
  let summary = "";
  for (const line of lines) {
    const m = /^\s*(.+?)\s+\|\s+(Bin\b.*|\d+)\s*([+-]*)\s*$/.exec(line);
    if (m) {
      const bars = m[3] ?? "";
      const binary = m[2]!.startsWith("Bin");
      const changes = binary ? 0 : Number(m[2]);
      const p = (bars.match(/\+/g) ?? []).length;
      const n = (bars.match(/-/g) ?? []).length;
      const total = p + n || 1;
      files.push({
        file: m[1]!.trim(),
        changes,
        plus: Math.round((changes * p) / total),
        minus: Math.round((changes * n) / total),
        binary,
      });
    } else if (/files? changed/.test(line)) {
      summary = line.trim();
    }
  }
  return { files, summary };
}

/** Uzun tarih: "7 Ekim 2026 Çarşamba" / "Wednesday, October 7, 2026". */
export function dateLong(d: Date): string {
  return d.toLocaleDateString(local(), {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
    timeZone: "Europe/Istanbul",
  });
}
