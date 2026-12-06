// Özel ada Türkçe hâl eki (kesme işaretiyle): Ayşe'nin, Deniz'in, Burak'a, Ayşe'yi, Burak'ta.
// Büyük ve küçük ünlü uyumu, ünlüyle biten adda kaynaştırma (n/y) ve sert ünsüzden sonra d→t.
// Düz JS: TS içe aktaramayan paketler (nazik) de kullanır; tipler tr-ek.d.mts.
// Yabancı adlarda yazıma göre yaklaşık sonuç verir (okunuşa bakılmaz).

/** @typedef {"in" | "e" | "i" | "de" | "den"} HalEki */

const VOWELS = "aeıioöuü";
const BOLD = "aıou";
const ROUND = "oöuü";
/** Fıstıkçı Şahap: bu ünsüzlerden sonra d → t. */
const HARD = "fstkçşhp";

/** Adın son ünlüsü (yoksa "e" sayılır: ince düz). */
/** @param {string} ad */
function lastVowel(name) {
  const small = name.toLocaleLowerCase("tr-TR");
  for (let i = small.length - 1; i >= 0; i--) {
    const h = small[i];
    if (VOWELS.includes(h)) return h;
  }
  return "e";
}

/** İki yönlü (e/a) ve dört yönlü (i/ı/u/ü) uyumlu ünlü. */
/** @param {string} unlu */
function binary(vowel) {
  return BOLD.includes(vowel) ? "a" : "e";
}
/** @param {string} unlu */
function quad(vowel) {
  const bold = BOLD.includes(vowel);
  const round = ROUND.includes(vowel);
  if (bold) return round ? "u" : "ı";
  return round ? "ü" : "i";
}

/** Ada hâl ekini kesme işaretiyle ekler: `halEki("Deniz", "in")` → "Deniz'in". */
/**
 * @param {string} ad
 * @param {HalEki} ek
 * @returns {string}
 */
export function caseSuffix(name, suffix) {
  const clean = name.trim();
  if (!clean) return clean;
  const end = clean.slice(-1).toLocaleLowerCase("tr-TR");
  const withVowelEnds = VOWELS.includes(end);
  const u = lastVowel(clean);
  let body = "";
  switch (suffix) {
    case "in":
      body = (withVowelEnds ? "n" : "") + quad(u) + "n";
      break;
    case "i":
      body = (withVowelEnds ? "y" : "") + quad(u);
      break;
    case "e":
      body = (withVowelEnds ? "y" : "") + binary(u);
      break;
    case "de":
    case "den":
      body = (HARD.includes(end) ? "t" : "d") + binary(u) + (suffix === "den" ? "n" : "");
      break;
  }
  return `${clean}'${body}`;
}
