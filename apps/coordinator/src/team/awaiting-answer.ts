// Düz metinle soru (2026-10-22): çalışan kullanıcıya AskUserQuestion yerine düz metinle soru sorup ya
// da onay isteyip turunu bitirince kart "Boşta" değil "Cevabınızı bekliyor" gösterir. Saf algılayıcı:
// turun son asistan metni kullanıcıdan cevap bekliyor mu. Yanlış alarm az olsun diye yalnız güçlü
// işaretler sayılır: son paragraflardaki soru cümlesi, ikinci kişiye açık onay/izin isteği ("izin
// verirseniz", "onaylıyor musunuz", "karar sizde"), "…yazarsanız/derseniz …ederim" koşulu.
// Kod, satır içi kod, adres ve tırnak içi metin (örnek komut, alıntı) bakılmadan atılır; "isterseniz
// …" gibi teklifler ve koordinatörden beklenen cevap sayılmaz. Gerçek döküm örnekleriyle sınandı
// (cevap-bekliyor.test.ts).

import { workerNames, address } from "@workspace/shared";

/** Türkçe harf (\b ve \w Türkçe harfleri tanımaz). */
const H = "a-zçğıöşüâîû0-9";
const before = `(?<![${H}])`;
const later = `(?![${H}])`;
const re = (source: string) =>
  new RegExp(source.replaceAll("<", before).replaceAll(">", later), "u");

/** Soru cümlesi yalnız son bu kadar paragrafta aranır (baştaki "Neden? Çünkü…" sayılmaz). */
const QUESTION_PARAGRAPH = 3;

/** Metinden bakılmayacak kısımlar: kod blokları, satır içi kod, adresler, tırnak içi, biçim işaretleri. */
export function plain(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, "\n")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/"[^"\n]{0,200}"|“[^”\n]{0,200}”|«[^»\n]{0,200}»/g, " ")
    .replace(/[*_~]+/g, "")
    .replace(/\[\[[^\]]*\]\]/g, " ")
    .toLocaleLowerCase("tr");
}

/** Paragraflar (boş satırla ayrılmış bloklar). */
function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Cümleler: nokta, soru, ünlem ya da satır sonuyla biter (liste maddesi ayrı cümle). */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((c) => c.trim())
    .filter(Boolean);
}

/** İkinci kişiye açık onay/izin/cevap isteği (cümlenin herhangi bir yerinde). */
const REQUEST = [
  // "izin verirseniz", "onay verir misiniz", "izni verin"
  re(
    "<(izin|izni|onay|onayı)\\s+(ver(ir|ebilir)?seniz|ver(ir|ebilir)\\s+mi(siniz|sin)|verin|veriniz)>",
  ),
  // "onaylarsanız", "onaylarsan", "onaylıyor musunuz", "onaylar mısın"
  re("<onaylarsan([ıi]z)?>|<onayl[ıi]yor\\s+musun(uz)?>|<onaylar\\s+m[ıi]s[ıi]n([ıi]z)?>"),
  // "onayın gerek", "onayınız lazım", "cevabınızı (hâlâ) bekliyorum", "kararınızı bekliyor"
  re(
    "<(onay|izn|cevab|karar|dönüş)[ıiuü]n([ıiuü]z)?[ıiuü]?\\s+((hâlâ|henüz|yine)\\s+)?(gerek(iyor|li)?|lazım|bekl(iyorum|iyor|eyeceğim))>",
  ),
  // "sizin girmeniz gerekiyor", "sizden beklenen iki şey"
  re("<sizin\\s+[^.;:]{0,60}(man[ıi]z|men[ıi]z)\\s+gerek|<sizden\\s+beklenen>"),
  // "karar sizde", "siz karar verin", "ne yapılacağı sizin kararınız."
  re("<karar(ı)?\\s+sizde>|<siz\\s+karar\\s+verin>|<sizin\\s+karar[ıi]n[ıi]z>"),
  // "…ayım mı", "…eyim mi" (soru işaretsiz öneri sorusu)
  re("[ıiaeuüoö]y?(ayım|eyim)\\s+m[ıi]>"),
];

/** "yazarsanız / derseniz / onaylarsanız … çalıştırırım / iletirim": kullanıcının cevabına bağlı eylem. */
const CONDITION = re("<[a-zçğıöşü']+(rsan[ıi]z|rseniz)>");
const OFFER = re("<(isterseniz|dilerseniz|istiyorsanız|istemiyorsanız|arzu\\s+ederseniz)>");
// Birinci tekil eylem: geniş zaman ("eklerim", "iletirim"), şimdiki ("başlıyorum"), gelecek
// ("yazacağım"). Geniş zamanda en az 6 harf: "sürüm", "birim" gibi adlar eylem sayılmasın.
const BEN_I_DO = re(
  "([a-zçğıöşü']{3,}[aeıiuü]r(ım|im|um|üm)|[a-zçğıöşü']+[ıiuü]yorum|[a-zçğıöşü']+(acağım|eceğim))>",
);

/**
 * Kullanıcıya değil başkasına ait bekleme ("koordinatörün cevabını bekliyorum", "@yazilim2 onayını
 * bekliyor") ya da kendi arayüzü olan onay kartı ("kart #100 kullanıcının onayını bekliyor"):
 * kartta Onaylar rozeti zaten görünür. Kullanıcıdan üçüncü kişi diye söz eden cümle koordinatöre
 * yazılmış bilgidir.
 */
let someoneCache: { anahtar: string; pattern: RegExp } | null = null;
/** Ad listesi ve hitap ayardan gelir; değişmedikçe desen yeniden kurulmaz. */
function someone(): RegExp {
  const small = (s: string) => s.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}\s'-]/gu, "");
  const names = workerNames().map(small);
  const addresses = [address("in"), address("e"), address("den")].map(small);
  const key = `${names.join(",")}|${addresses.join(",")}`;
  if (someoneCache?.anahtar !== key) {
    someoneCache = {
      anahtar: key,
      pattern: re(
        `<(koordinat[öo]r|${names.join("|")}|çalışan|üye|yaz[ıi]l[ıi]m|mekanik|elektronik|arge|kart|${addresses.join("|")})|@[a-z]|#\\d`,
      ),
    };
  }
  return someoneCache.pattern;
}

/** Soru cümlesi: "?" ile biter (ardından kapanan ayraç/emoji olabilir). */
const QUESTION = /\?[)\]\s\p{Extended_Pictographic}]*$/u;
/** Başkasına sorulmuş soru aktarımı ("koordinatöre sordum: …?"). */
const TRANSFER = re("<sordum>");
/** Üçüncü kişinin cevabı/onayı ("Deniz'in cevabını bekliyorum"); "senin/sizin" ikinci kişidir. */
const THIRD = /(?<!s[ei])(n[ıiuü]n|'n?[ıiuü]n)\s+(onay|izn|cevab|karar|dönüş)[ıiuü]n[ıiuü]\s+bekl/u;

/**
 * Mesaj açık bir onay kartından söz ediyor ("onay kartı #161 açıldı", "kart açık"): onay isteği kartın
 * Onaylar rozetiyle görünür, "onaylarsanız birleştiririm" gibi soru işaretsiz cümleler cevap beklemek
 * sayılmaz (2026-12-01 Byte yanlış alarmı). Açık soru cümlesi yine sayılır.
 */
const CARD_OPEN = re("<onay\\s+kart[ıi]|<kart\\s+#\\d|<kart(ı)?\\s+(açık|açıldı|açtım)>");

/**
 * Teslim özeti (2026-12-07 Bolt #210 yanlış alarmı): ilk paragraf "teslim ettim / teslim edildi" diyor
 * ya da metin teslim bloğu biçiminde ("Done: … Evidence: …", "Self-score: …"). İş koordinatöre teslim
 * edilmiştir; "Hâlâ açık olanlar: … sizin onayınızı bekliyor" gibi durum satırları soru sayılmaz.
 * Açık soru cümlesi yine sayılır.
 */
const DELIVERED = re("<teslim\\s+(ettim|edildi|edilmiştir)>|<teslim\\s+blo[ğg]u>");
const SUBMIT_BLOCK =
  /(^|\n)\s*(done|bitti):[^\n]*\n[\s\S]*\n\s*(evidence|kanıt|self-score|öz-puan):/u;

function deliverySummary(plainText: string): boolean {
  const first = paragraphs(plainText)[0] ?? "";
  return DELIVERED.test(first) || SUBMIT_BLOCK.test(plainText);
}

/** Cevap bekleten cümle (sadeleşmiş, küçük harf); yoksa null. Neden: test ve değerlendirme. */
export function answerSentence(text: string): string | null {
  const plainText = plain(text);
  const onCard = CARD_OPEN.test(plainText) || deliverySummary(plainText);
  const ps = paragraphs(plainText);
  for (const [i, p] of ps.entries()) {
    const atEnds = i >= ps.length - QUESTION_PARAGRAPH;
    for (const c of sentences(p)) {
      // Soru cümlesi okuyana (kullanıcıya) sorulur; başkasının adı geçse de ("Deniz'e ileteyim mi?").
      if (atEnds && QUESTION.test(c) && !TRANSFER.test(c)) return c;
      if (onCard || someone().test(c) || THIRD.test(c)) continue;
      if (REQUEST.some((r) => r.test(c))) return c;
      if (CONDITION.test(c) && !OFFER.test(c) && BEN_I_DO.test(c)) return c;
    }
  }
  return null;
}

/** Tur sonu metni kullanıcıdan cevap/onay bekliyor mu. */
export function isAnswerWaiting(text: string): boolean {
  return answerSentence(text) !== null;
}
