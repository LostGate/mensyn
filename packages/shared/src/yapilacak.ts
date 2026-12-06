// Yapılacaklar panosu (2026-11-14): sütunlar ve saf yardımcılar. Web panosu (istemci), web API'si ve
// koordinatörün `yapilacak` komutu aynı kuralları kullanır; veritabanı işlemleri @workspace/db'de.

export const TODO_COLUMNS = ["yapilacak", "suruyor", "bekliyor", "yapildi"] as const;
export type TodoColumn = (typeof TODO_COLUMNS)[number];

/** Yapıldı sütununda açık duran günler; daha eskiler "Eskiler" altında katlanır. */
export const DONE_OPEN_DAY = 7;

export const TODO_TITLE_MAX = 200;
export const TODO_NOT_MAX = 1000;

const TR: Record<string, string> = {
  ı: "i",
  İ: "i",
  ş: "s",
  Ş: "s",
  ğ: "g",
  Ğ: "g",
  ü: "u",
  Ü: "u",
  ö: "o",
  Ö: "o",
  ç: "c",
  Ç: "c",
  â: "a",
  î: "i",
  û: "u",
};

function plain(text: string): string {
  return text
    .trim()
    .replace(/[ıİşŞğĞüÜöÖçÇâîû]/g, (h) => TR[h] ?? h)
    .toLowerCase();
}

/** "Sürüyor", "suruyor", "yapıldı" → sütun; tanınmazsa null. */
export function columnResolve(text: string): TodoColumn | null {
  const s = plain(text).replace(/\s+/g, "");
  return (TODO_COLUMNS as readonly string[]).includes(s) ? (s as TodoColumn) : null;
}

/** Proje etiketi slug'a çevrilir: "Kişisel" → "kisisel", "Ev Atölyesi" → "ev-atolyesi"; boşsa null. */
export function projectLabelResolve(text: string | null | undefined): string | null {
  if (!text) return null;
  const s = plain(text)
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return s || null;
}

/** Slug'dan okunur ad (bilinen proje adı yoksa): "kisisel" → "Kişisel", "ev-atolyesi" → "Ev atolyesi". */
export function labelName(slug: string): string {
  if (slug === "kisisel") return "Kişisel";
  const s = slug.replace(/-/g, " ");
  return s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);
}

/** Yerel gün (YYYY-MM-DD). */
export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-11-20" geçerli bir gün mü. */
export function dayValid(text: string): boolean {
  if (!DAY.test(text)) return false;
  const d = new Date(`${text}T00:00:00`);
  return !Number.isNaN(d.getTime()) && localDay(d) === text;
}

/** İçinde bulunulan haftanın pazartesi ve pazar günleri (yerel). */
export function weekInterval(now: Date): { bas: string; son: string } {
  const g = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const back = (g.getDay() + 6) % 7; // pazartesi 0
  const start = new Date(g.getFullYear(), g.getMonth(), g.getDate() - back);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  return { bas: localDay(start), son: localDay(end) };
}

export interface TodoEssence {
  column: TodoColumn;
  date: string | null;
  doneAt: string | null;
}

/**
 * "Bu hafta" filtresi: açık kartlarda tarihi bu haftaya düşen ya da geçmiş olan (unutulmasın),
 * Yapıldı'da bu hafta biten. Tarihsiz açık kart filtreye girmez.
 */
export function isThisWeek(k: TodoEssence, now: Date): boolean {
  const { bas: start, son: end } = weekInterval(now);
  if (k.column === "yapildi") return !!k.doneAt && localDay(new Date(k.doneAt)) >= start;
  return !!k.date && k.date <= end;
}

/** Tarihi geçmiş açık kart mı (kartta uyarı rengi). */
export function delayed(k: TodoEssence, now: Date): boolean {
  return k.column !== "yapildi" && !!k.date && k.date < localDay(now);
}

/** Yapıldı kartlarını yeni (son YAPILDI_ACIK_GUN gün) ve eski diye ayırır; sıra korunur. */
export function doneSplit<T extends { doneAt: string | null }>(
  cards: T[],
  now: Date,
  day = DONE_OPEN_DAY,
): { yeni: T[]; eski: T[] } {
  const limit = now.getTime() - day * 86_400_000;
  const newValue: T[] = [];
  const old: T[] = [];
  for (const k of cards) {
    const t = k.doneAt ? new Date(k.doneAt).getTime() : Number.NaN;
    (Number.isNaN(t) || t >= limit ? newValue : old).push(k);
  }
  return { yeni: newValue, eski: old };
}

/** İki komşunun arasına düşen sıra değeri (null: uç). */
export function orderBetween(previous: number | null, next: number | null): number {
  if (previous === null && next === null) return 1000;
  if (previous === null) return next! - 1000;
  if (next === null) return previous + 1000;
  return (previous + next) / 2;
}
