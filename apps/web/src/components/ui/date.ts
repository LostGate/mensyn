// Tarih alanının saf yardımcıları: değer her zaman ISO ("2026-12-05"), görünen biçim "05.12.2026".

import { dateExtraText } from "@/lib/strings-extra";

const two = (n: number) => String(n).padStart(2, "0");

export const makeIso = (y: number, a: number, g: number) => `${y}-${two(a)}-${two(g)}`;

/** "2026-12-05" → "05.12.2026"; geçersizse boş. */
export function showIsoTo(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? dateExtraText.display(m[3]!, m[2]!, m[1]!) : "";
}

/** "5.12.2026", "05/12/2026", "5-12-2026" → "2026-12-05"; gerçek olmayan gün (31.02) → null. */
export function showToIso(text: string): string | null {
  const m = /^\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s*$/.exec(text);
  if (!m) return null;
  // Sıra dile göre: Türkçe gün.ay.yıl, İngilizce ay/gün/yıl.
  const monthFirst = dateExtraText.displayOrder === "agy";
  const [g, a, y] = [Number(m[monthFirst ? 2 : 1]), Number(m[monthFirst ? 1 : 2]), Number(m[3])];
  const d = new Date(y, a - 1, g);
  if (d.getFullYear() !== y || d.getMonth() !== a - 1 || d.getDate() !== g) return null;
  return makeIso(y, a, g);
}

export interface Day {
  iso: string;
  gun: number;
  thisMonth: boolean;
}

/** Pazartesiyle başlayan 6 haftalık ay ızgarası (42 gün). `ay` 1–12. */
export function monthGrid(year: number, month: number): Day[] {
  const first = new Date(year, month - 1, 1);
  const drift = (first.getDay() + 6) % 7; // Pazartesi = 0
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(year, month - 1, 1 - drift + i);
    return {
      iso: makeIso(d.getFullYear(), d.getMonth() + 1, d.getDate()),
      gun: d.getDate(),
      thisMonth: d.getMonth() === month - 1,
    };
  });
}

/** Ay ve kısa hafta günü adları dile göre; erişimde okunur. */
export const months = (): readonly string[] => dateExtraText.months;
export const weekDays = (): readonly string[] => dateExtraText.weekDays;

export const PANEL_G = 264;
export const PANEL_Y = 340;
const INTERIM = 6;
const EDGE = 8;

export type PanelPlace = { left: number; top: number; maxHeight?: number };

/** Takvim panelinin konumu: alanın (r) dışında, görünür alanın (g×y) içinde. */
export function panelPlace(
  r: { left: number; right: number; top: number; bottom: number },
  h: number,
  g: number,
  y: number,
): PanelPlace {
  const fromLeft = Math.max(EDGE, Math.min(r.left, g - PANEL_G - EDGE));
  const sub = y - EDGE - (r.bottom + INTERIM);
  const upper = r.top - INTERIM - EDGE;
  if (h <= sub) return { left: fromLeft, top: r.bottom + INTERIM };
  if (h <= upper) return { left: fromLeft, top: r.top - INTERIM - h };
  const vertical = Math.max(EDGE, Math.min(r.top + (r.bottom - r.top) / 2 - h / 2, y - EDGE - h));
  if (h <= y - 2 * EDGE) {
    if (r.right + INTERIM + PANEL_G <= g - EDGE) return { left: r.right + INTERIM, top: vertical };
    if (r.left - INTERIM - PANEL_G >= EDGE)
      return { left: r.left - INTERIM - PANEL_G, top: vertical };
  }
  return sub >= upper
    ? { left: fromLeft, top: r.bottom + INTERIM, maxHeight: Math.max(0, sub) }
    : { left: fromLeft, top: EDGE, maxHeight: Math.max(0, upper) };
}
