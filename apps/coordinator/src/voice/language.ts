// Seslendirilen cevabın dil denetimi: Türkçe konuşulurken koordinatör İngilizceye kayarsa (2026-10-26,
// proje slug'ları) fark edilsin; İngilizce konuşulunca İngilizce cevap kayma değildir (2026-12-04).
// Hafif sezgi: Türkçe işaretleri (özel harfler, bağlaçlar, ekler) ile İngilizce işlev
// sözcükleri sayılır. Kod, yol, bağlantı ve tırnak içi (commit mesajı vb.) önce atılır; İngilizce
// terim geçen Türkçe cümle Türkçe sayılır. Kısa ya da kararsız metinde "İngilizce" denmez.
import { address } from "@workspace/shared";

/** Bundan az sözcüklü metinde karar verilmez (tek "OK", "Done" gibi). */
export const LANGUAGE_MIN_WORD = 6;

const TR_WORD = new Set(
  (
    "ve bir bu şu o da de ki mi mı mu mü ne ile için gibi daha çok az ama fakat ya veya hem " +
    "var yok değil evet hayır tamam tamamdır efendim şimdi sonra önce hemen artık zaten yine " +
    "her hiç en kadar göre olarak oldu olur olan ise diye ben sen biz siz onlar bunu şunu onu " +
    "bunun şunun onun bana sana ona size bize burada orada nasıl neden niye hangi kim yani " +
    "bitti başladı devam ediyor ediyorum yapıyorum bakıyorum açtım açıyorum ekledim yazdım"
  ).split(" "),
);

const EN_WORD = new Set(
  (
    "the a an and or but so is are was were be been being am i i'm i'll i've it it's its " +
    "this that these those there they them their we our you your he she his her to of for " +
    "in on at by with from into about as now then just also not no yes will would can could " +
    "should have has had do does did done if when what which who how let me my up out all " +
    "first next once because than only still already"
  ).split(" "),
);

/** Türkçe ek sonları (İngilizcede bu biçimde pek bitmez). */
const TR_EK =
  /(?:yor|yorum|yoruz|ıyor|iyor|uyor|üyor|acağım|eceğim|acak|ecek|dır|dir|dur|dür|tır|tir|mış|miş|muş|müş|ları|leri|ların|lerin|ında|inde|dan|den|tan|ten)$/;

const TR_LETTER = /[çğıöşüÇĞİÖŞÜ]/;

/** Kod, yol, bağlantı, etiket ve tırnak içini atar: bunlar dil sayılmaz. */
export function languageText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[\[[^\]]*\]\]/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/["“”][^"“”]*["“”]/g, " ")
    .replace(/\S*[\\/]\S*/g, " ")
    .replace(/\S+\.(?:ts|tsx|js|mjs|json|md|py|lua|luau|step|stl|pdf|png|exe)\b/gi, " ")
    .replace(/@\S+/g, " ");
}

export interface LanguageResult {
  word: number;
  tr: number;
  en: number;
  /** Metin belirgin biçimde İngilizce. */
  english: boolean;
}

export function measureLanguage(text: string): LanguageResult {
  const words = languageText(text)
    .replace(/[’‘]/g, "'")
    .split(/[^a-zA-ZçğıöşüÇĞİÖŞÜâîû']+/)
    .map((s) => s.replace(/^'+|'+$/g, ""))
    .filter((s) => s.length > 0);
  let tr = 0;
  let en = 0;
  for (const s of words) {
    // Büyük "I" Türkçe küçültmede "ı" olur; harf denetimi özgün yazımda, sözlük denetimi küçükte.
    const k = s.toLowerCase().replace(/̇/g, "");
    if (TR_LETTER.test(s) || TR_WORD.has(k)) tr++;
    else if (EN_WORD.has(k)) en++;
    // "main'e", "PR'ı": kesme işaretinden sonraki Türkçe ek ("Bob's", "it'll" İngilizce kalır).
    else if (/'(?!(?:s|t|d|m|ll|re|ve)$)[a-z]+$/.test(k)) tr++;
    else if (k.length > 4 && TR_EK.test(k)) tr++;
  }
  const word = words.length;
  const english = word >= LANGUAGE_MIN_WORD && en >= 3 && en >= 3 * tr && en / word >= 0.2;
  return { word: word, tr, en, english: english };
}

/**
 * Kayma: cevap belirgin biçimde İngilizce ama kullanıcının son sözü açıkça Türkçe. Kullanıcı İngilizce de
 * yazabilir; son söz İngilizce ya da dili belirsizse (kısa komut, henüz söz yok) İngilizce cevap kayma değildir.
 */
export const isLanguageDrift = (reply: LanguageResult, userLanguage: "tr" | "en" | null): boolean =>
  reply.english && userLanguage === "tr";

/** Kayma görülünce koordinatöre giden sistem bildirimi. */
export const languageCorrection = (): string =>
  "Your last spoken reply was voiced in English. Every reply to " +
  address() +
  " must be in the language " +
  address() +
  " writes in (code names, terms and commit messages may stay as they are). If " +
  address() +
  " writes in Turkish, answer this notice with one short Turkish sentence and write in Turkish from now on; " +
  "if " +
  address() +
  " writes in English, ignore this notice.";
