// Arayüz dili (2026-12-03): varsayılan İngilizce, Türkçe profil menüsünden seçilir. Seçim tek bir
// sunucu ayarıdır (settings tablosu, `arayuz_dili`; her cihaz aynı dili görür). Sunucu dili
// globalThis'te tutar (lib/dil-sunucu.ts doldurur), tarayıcı <html lang>'dan okur. Metin nesneleri
// `dilli()` ile sarılır: her erişimde o anki dilin nesnesini verir, kod `metinler.x.y` yazmaya devam eder.

export type Language = "en" | "tr";
export const LANGUAGES: readonly Language[] = ["en", "tr"];
export const DEFAULT_LANGUAGE: Language = "en";
/** Dil adları her dilde kendi yazılışıyla görünür. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: "English", tr: "Türkçe" };
/** settings tablosundaki anahtar. */
export { UI_LANGUAGE_KEY as LANGUAGE_SETTING_KEY } from "@workspace/shared";

declare global {
  var __wsDil: Language | undefined;
}

export function validLanguage(x: unknown): x is Language {
  return x === "en" || x === "tr";
}

/** O anki arayüz dili. Sunucu ve testlerde globalThis, tarayıcıda <html lang>. */
export function activeLanguage(): Language {
  const g = globalThis.__wsDil;
  if (g) return g;
  if (typeof document !== "undefined") {
    return document.documentElement.lang === "tr" ? "tr" : "en";
  }
  return DEFAULT_LANGUAGE;
}

/** Sunucu ve testler içindir; tarayıcıda dil değişince sayfa yeniden yüklenir. */
export function setLanguage(language: Language): void {
  globalThis.__wsDil = language;
}

/** Intl için yerel: tarih, sayı, çoğul ve sıralama. */
export function local(language: Language = activeLanguage()): string {
  return language === "tr" ? "tr-TR" : "en-US";
}

/** Dile göre iki seçenekten birini verir (kısa metinler, tek seferlik dallar). */
export function select<T>(tr: T, en: T): T {
  return activeLanguage() === "tr" ? tr : en;
}

/**
 * İngilizce karşılığın biçimi: Türkçe nesnenin aynı şekli, sabit metin türleri `string`e açılır
 * (`as const` dizileri aynı uzunlukta kalır). Eksik ya da fazla anahtar derlemede yakalanır.
 */
export type Loosen<T> = T extends string
  ? string
  : T extends (...a: infer A) => infer R
    ? (...a: A) => Loosen<R>
    : T extends readonly unknown[]
      ? { readonly [K in keyof T]: Loosen<T[K]> }
      : T extends object
        ? { -readonly [K in keyof T]: Loosen<T[K]> }
        : T;

/**
 * İki dilli metin nesnesi: her özellik erişiminde o anki dilin nesnesine yönlenir. Yalnız üst
 * düzey sarılır; `metinler.ust` o anki dilin alt nesnesini olduğu gibi verir. Modül düzeyinde
 * alt nesne ya da metin saklamayın (dil değişince eski dilde kalır); erişimi işlevin içinde yapın.
 */
export function withLanguage<T extends object>(tr: T, en: Loosen<T>): T {
  const selected = (): T => (activeLanguage() === "tr" ? tr : (en as unknown as T));
  return new Proxy(tr, {
    get: (_, k) => Reflect.get(selected(), k),
    has: (_, k) => Reflect.has(selected(), k),
    ownKeys: () => Reflect.ownKeys(selected()),
    getOwnPropertyDescriptor: (_, k) => {
      const d = Reflect.getOwnPropertyDescriptor(selected(), k);
      return d ? { ...d, configurable: true } : undefined;
    },
  });
}

/** Sayıya göre tekil/çoğul (İngilizce). Türkçede sayıdan sonra ad tekil kalır. */
export function plural(n: number, singular: string, pluralForm = `${singular}s`): string {
  return new Intl.PluralRules("en-US").select(n) === "one" ? singular : pluralForm;
}

/** Sayıyı dile göre biçimler (binlik ayırıcı). */
export function number(n: number, option?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(local(), option);
}

/**
 * İlk boyamadan önce (layout.tsx <head>): Electron kabuğuna sayfanın dilini bildirir; durum sayfası,
 * sağ tık menüsü ve mini pencere aynı dilde açılır (apps/desktop/texts.cjs).
 */
export const languageScript = `try{var w=window.workspaceMasaustu;w&&w.dilAyarla&&w.dilAyarla(document.documentElement.lang)}catch(e){}`;

/** Yüzde: Türkçede işaret önde ("%42"), İngilizcede sonda ("42%"). */
export function percent(n: number | string): string {
  const value = typeof n === "number" ? number(n, { maximumFractionDigits: 1 }) : n;
  return activeLanguage() === "tr" ? `%${value}` : `${value}%`;
}

/** Kısa sayı (token): Türkçe "12 B", "1,2 M", "3,4 milyar"; İngilizce "12K", "1.2M", "3.4B". */
export function shortNumber(n: number, billion = false): string {
  const tr = activeLanguage() === "tr";
  const decimal = (x: number) => number(x, { maximumFractionDigits: 1 });
  if (billion && n >= 1_000_000_000)
    return tr ? `${decimal(n / 1e9)} milyar` : `${decimal(n / 1e9)}B`;
  if (n >= 1_000_000) return tr ? `${decimal(n / 1e6)} M` : `${decimal(n / 1e6)}M`;
  if (n >= 1_000)
    return tr ? `${number(Math.round(n / 1_000))} B` : `${number(Math.round(n / 1_000))}K`;
  return number(n);
}

/**
 * Modül düzeyinde kısaltma için: `const t = tembel(() => metinler.kullanim)` her erişimde o anki
 * dilin nesnesini verir (doğrudan `const t = metinler.kullanim` dili modül yüklenirken dondurur).
 */
export function lazy<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get: (_, k) => Reflect.get(get(), k),
    has: (_, k) => Reflect.has(get(), k),
    ownKeys: () => Reflect.ownKeys(get()),
    getOwnPropertyDescriptor: (_, k) => {
      const d = Reflect.getOwnPropertyDescriptor(get(), k);
      return d ? { ...d, configurable: true } : undefined;
    },
  });
}
