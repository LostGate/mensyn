// Koordinatörün ürettiği, sahibin arayüzde gördüğü metinler için arayüz dili (web ile aynı ayar).
import { type Db, readSetting } from "@workspace/db";
import { UI_LANGUAGE_KEY } from "@workspace/shared";

export type UiLanguage = "en" | "tr";

/** settings tablosundaki anahtar (apps/web/src/lib/language.ts ile aynı; kablo adı, değişmez). */

/** Ayar yoksa ya da okunamıyorsa İngilizce. */
export function uiLanguage(db: Db | null | undefined): UiLanguage {
  if (!db) return "en";
  try {
    const value = readSetting(db, UI_LANGUAGE_KEY);
    return value === "tr" ? "tr" : "en";
  } catch {
    return "en";
  }
}

/** İki dildeki metinden arayüz dilindekini seçer. */
export function pickText(lang: UiLanguage, text: { en: string; tr: string }): string {
  return lang === "tr" ? text.tr : text.en;
}
