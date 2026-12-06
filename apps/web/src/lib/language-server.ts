// Arayüz dili ayarının sunucu tarafı: settings tablosundan okur, globalThis'e (lib/dil.ts) yazar.
// Sunucu açılışında (instrumentation) ve her sayfa isteğinde (kök layout) okunur; değişiklik
// /api/ui-language'den gelir. Tablo yoksa ya da okunamazsa varsayılan dil.
import { readSetting, writeSetting } from "@workspace/db";
import { getDb } from "./db";
import {
  LANGUAGE_SETTING_KEY,
  DEFAULT_LANGUAGE,
  setLanguage,
  validLanguage,
  type Language,
} from "./language";

export function savedLanguage(): Language {
  try {
    const raw = readSetting(getDb(), LANGUAGE_SETTING_KEY);
    return validLanguage(raw) ? raw : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/** Kayıtlı dili okuyup sunucunun etkin dili yapar; o dili döndürür. */
export function loadServerLanguage(): Language {
  const language = savedLanguage();
  setLanguage(language);
  return language;
}

export function saveLanguage(language: Language): void {
  writeSetting(getDb(), LANGUAGE_SETTING_KEY, language);
  setLanguage(language);
}
