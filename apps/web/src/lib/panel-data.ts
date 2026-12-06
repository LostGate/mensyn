// Panel sayfaları (Durum, Teslimler) için saf veri yardımcıları: günlük seriler, trend ve dağılımlar.
// Günler İstanbul saatine göre ayrılır.
import { local } from "./language";

const TZ = "Europe/Istanbul";
const DAY_MS = 86_400_000;

/** ISO zamanın İstanbul'daki günü: "YYYY-MM-DD". */
export function dayKey(t: number | string): string {
  const d = typeof t === "number" ? new Date(t) : new Date(t);
  return d.toLocaleDateString("sv-SE", { timeZone: TZ });
}

/** Bugün dahil son `gun` günün anahtarları (eskiden yeniye). */
export function lastDays(day: number, now: number): string[] {
  const out: string[] = [];
  for (let i = day - 1; i >= 0; i--) out.push(dayKey(now - i * DAY_MS));
  // Yaz saati geçişinde aynı gün iki kez çıkabilir.
  return [...new Set(out)];
}

/** Son `gun` gündeki günlük sayılar (eskiden yeniye). */
export function dailySeries(
  times: (string | null | undefined)[],
  day: number,
  now: number,
): number[] {
  const days = lastDays(day, now);
  const count = new Map(days.map((g) => [g, 0]));
  for (const z of times) {
    if (!z) continue;
    const g = dayKey(z);
    if (count.has(g)) count.set(g, count.get(g)! + 1);
  }
  return days.map((g) => count.get(g)!);
}

export interface Trend {
  simdi: number;
  once: number;
  /** Yüzde fark; önceki dönem 0 ise null. */
  fark: number | null;
}

/** Serinin son `donem` günü ile ondan önceki `donem` günün toplamı. */
export function trend(series: number[], period = 7): Trend {
  const sum = (a: number[]) => a.reduce((t, n) => t + n, 0);
  const now = sum(series.slice(-period));
  const before = sum(series.slice(-2 * period, -period));
  if (before === 0) return { simdi: now, once: before, fark: now > 0 ? null : 0 };
  return { simdi: now, once: before, fark: Math.round(((now - before) / before) * 100) };
}

export interface DailyBreakdown {
  gun: string;
  degerler: Record<string, number>;
}

/** Günlük sayıların bir anahtara (proje, üye…) göre kırılımı. */
export function dailyBreakdown<T>(
  items: T[],
  time: (o: T) => string | null | undefined,
  key: (o: T) => string,
  day: number,
  now: number,
): DailyBreakdown[] {
  const lines = lastDays(day, now).map((g) => ({
    gun: g,
    degerler: {} as Record<string, number>,
  }));
  const find = new Map(lines.map((s) => [s.gun, s]));
  for (const o of items) {
    const z = time(o);
    if (!z) continue;
    const s = find.get(dayKey(z));
    if (!s) continue;
    const k = key(o);
    s.degerler[k] = (s.degerler[k] ?? 0) + 1;
  }
  return lines;
}

export type FileType = "pdf" | "gorsel" | "belge" | "tablo" | "model" | "diger";

const TYPES: [FileType, RegExp][] = [
  ["pdf", /\.pdf$/i],
  ["gorsel", /\.(png|jpe?g|gif|webp|svg)$/i],
  ["belge", /\.(md|txt|docx?|pptx?|html?)$/i],
  ["tablo", /\.(xlsx?|csv|tsv)$/i],
  ["model", /\.(stl|step|stp|3mf|obj|glb|f3d|sldprt|sldasm|kicad_\w+)$/i],
];

export function fileType(name: string): FileType {
  return TYPES.find(([, re]) => re.test(name))?.[0] ?? "diger";
}

/** Dosya türlerine göre sayım (büyükten küçüğe, sıfırlar atılır). */
export function byType(names: string[]): { tur: FileType; n: number }[] {
  const count = new Map<FileType, number>();
  for (const a of names) {
    const t = fileType(a);
    count.set(t, (count.get(t) ?? 0) + 1);
  }
  return [...count].map(([type, n]) => ({ tur: type, n })).sort((a, b) => b.n - a.n);
}

/** "2026-10-07" → "7 Eki" (İngilizce "Oct 7"); arayüz dilinde. */
export function dayLabel(day: string): string {
  const [y, a, g] = day.split("-").map(Number);
  return new Date(Date.UTC(y ?? 2000, (a ?? 1) - 1, g ?? 1, 12)).toLocaleDateString(local(), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}
