// Koordinatörün cevap dili: Yöneticinin mesajı Türkçe mi İngilizce mi (2026-12-06). Bağlam
// İngilizceye kayınca koordinatör Türkçe mesaja İngilizce cevap veriyordu; her kullanıcı mesajına
// gizli bir dil satırı eklenir. Saf ve bağımlılıksız: yalnız metne bakar.

export type ReplyLanguage = "tr" | "en";

/** Türkçeye özgü harfler (İngilizcede geçmez). */
const TR_LETTERS = /[çğışöüÇĞİŞÖÜ]/;

/** Sık Türkçe kelimeler; Türkçe harfsiz (klavyesiz) yazımlar da dahil. */
const TR_WORDS = new Set(
  (
    "ve veya ile ama fakat ki de da mi mı mu mü ne ni neden niye nasil nasıl nerede hangi kim " +
    "bu şu su o bunu şunu sunu onu bunlar şunlar bir birde iki her hep hiç hic çok cok az daha en " +
    "var yok değil degil evet hayır hayir tamam tamamdır tamamdir olur olmaz oldu olsun peki tabi " +
    "tabii hadi haydi şimdi simdi sonra önce once artık artik bence belki gibi kadar için icin diye " +
    "bak baksana yap yapalım yapalim yapar yaptın yaptin yapma et etme ekle eklet düzelt duzelt sil " +
    "göster goster gönder gonder aç ac kapat bitti bitir geçti gecti başla basla dur devam neler " +
    "ben sen biz siz beni seni bana sana bize bizi abi kanka lütfen lutfen sağol sagol teşekkürler " +
    "tesekkurler eyvallah hallet halledelim bakalım bakalim gördüm gordum anladım anladim böyle " +
    "boyle öyle oyle şöyle soyle iyi kötü kotu güzel guzel yeni eski hala hâlâ zaten neyse"
  ).split(/\s+/),
);

/** Sık İngilizce kelimeler (Türkçe yazımda tek başına geçmeyenler). */
const EN_WORDS = new Set(
  (
    "the a an is are was were be been am do does did don't doesn't can can't could would should " +
    "will won't shall may might must have has had i i'm you we they he she it it's this that these " +
    "those what why how when where which who there here and or but not no yes yeah okay ok please " +
    "thanks thank fix add make show check look let let's me my your our their to of in on at for " +
    "from with about into just also now then again still why's what's done good great sure need " +
    "want try run send open close stop start update change remove delete keep use get got go"
  ).split(/\s+/),
);

/** Türkçe ek kalıpları (bitişik yazılmış soru eki dahil: "geçtimi", "oldumu"). */
const TR_SUFFIX =
  /(iyor|ıyor|uyor|üyor|yor)(um|sun|uz|lar|du|muş|mus)?$|(mış|miş|muş|müş)$|(dı|di|du|dü|tı|ti|tu|tü)(m|n|k|mı|mi|mu|mü)$|(ları|leri|lar|ler)(ı|i|da|de|dan|den)?$|(sın|sin|sun|sün|alım|elim|alim)$/;

/** Kod, yol, adres ve komut gibi dilden bağımsız parçaları atar. */
function proseOnly(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\S*[\\/]\S*/g, " ") // yollar: C:\..., src/x.ts
    .replace(/\S+\.\w{1,5}\b/g, " "); // dosya adları: a.pdf
}

/** "İ" → "i" (toLowerCase "i̇" üretir), sonra küçük harf. */
function lower(s: string): string {
  return s.replace(/İ/g, "i").toLowerCase();
}

/**
 * Mesajın dili; belirsizse (çok kısa, yalnız kod, iki dil eşit) null.
 * Türkçe harf güçlü işarettir; yoksa sık kelimeler ve Türkçe ekler sayılır.
 */
export function detectLanguage(text: string): ReplyLanguage | null {
  const words = lower(proseOnly(text))
    .split(/[^\p{L}']+/u)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
  let tr = 0;
  let en = 0;
  for (const w of words) {
    if (TR_LETTERS.test(w)) tr += 2;
    else if (TR_WORDS.has(w)) tr += 1;
    else if (EN_WORDS.has(w)) en += 1;
    else if (w.length >= 5 && TR_SUFFIX.test(w)) tr += 0.5;
  }
  if (tr === en) return null;
  return tr > en ? "tr" : "en";
}

/** Dilin nereden geldiği: mesajın kendisi, önceki kullanıcı mesajı ya da arayüz dili. */
export type LanguageSource = "message" | "previous" | "ui";

/** Mesajdan, o belirsizse önceki mesajın dilinden, o da yoksa arayüz dilinden karar verir. */
export function resolveReplyLanguage(
  text: string,
  previous: ReplyLanguage | null,
  ui: ReplyLanguage,
): { language: ReplyLanguage; source: LanguageSource } {
  const found = detectLanguage(text);
  if (found) return { language: found, source: "message" };
  if (previous) return { language: previous, source: "previous" };
  return { language: ui, source: "ui" };
}

/** Modele eklenen gizli satır (sohbette görünmez). `name`: kullanıcının hitabı. */
export function replyLanguageLine(
  language: ReplyLanguage,
  source: LanguageSource,
  name: string,
): string {
  if (language === "tr") {
    const why = source === "message" ? `${name} Türkçe yazdı` : `${name} Türkçe konuşuyor`;
    return `[Sistem · cevap dili: Türkçe — ${why}; cevabın tamamı Türkçe, yalnız kod/komut/yol olduğu gibi]`;
  }
  const why = source === "message" ? `${name} wrote in English` : `${name} is speaking English`;
  return `[System · reply language: English — ${why}; reply entirely in English, only code/commands/paths as they are]`;
}
