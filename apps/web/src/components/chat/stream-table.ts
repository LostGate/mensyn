/**
 * Akan tabloyu sabit tutar: yarım gelen son satır gizlenir (tamamlanınca bütün olarak belirir),
 * sütun genişlikleri başlıktan bir kez hesaplanır, gövde satırları geldikçe sütunlar kaymaz.
 */
const TABLE_ROW = /^\s*\|.*\|\s*$/;

const cellCount = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|").length;

/** Akarken metnin son satırı yarım bir tablo satırıysa onu çıkarır. */
export function hideHalfLine(text: string): string {
  const cut = text.lastIndexOf("\n");
  const last = text.slice(cut + 1);
  if (!/^\s*\|/.test(last)) return last.trim() === "" ? titleHold(text) : text;
  const hidden = text.slice(0, cut + 1);
  if (!TABLE_ROW.test(last)) return titleHold(hidden);
  // Kapanmış ama başlıktan az hücreli satır: hücreleri gelmeye devam ediyor.
  const previous = hidden.split("\n").slice(0, -1);
  let start = previous.length;
  while (start > 0 && TABLE_ROW.test(previous[start - 1]!)) start--;
  // Başlık satırı: hücre sayısı satır sonu gelene dek belli değil.
  if (start === previous.length) return hidden;
  const title = previous[start]!;
  return cellCount(last) < cellCount(title) ? titleHold(hidden) : text;
}

/**
 * Metin tek başına duran bir başlık satırıyla bitiyorsa onu da çıkarır: hiza satırı gelmeden
 * çizilen başlık, hiza gelince yer değiştirir. Başlık ve hiza birlikte belirir.
 */
function titleHold(text: string): string {
  if (/\n[ \t]*\n\s*$/.test(text)) return text; // boş satır geldi: tablo bitmiş
  const body = text.replace(/\s+$/, "");
  const cut = body.lastIndexOf("\n");
  const last = body.slice(cut + 1);
  if (!TABLE_ROW.test(last)) return text;
  const previous = cut < 0 ? "" : body.slice(body.lastIndexOf("\n", cut - 1) + 1, cut);
  return TABLE_ROW.test(previous) ? text : body.slice(0, cut + 1);
}

/**
 * Akarken yarım kod çitini gizler: tek ya da çift ters tırnakla biten satır (çit tamamlanmamış)
 * ve dil satırı bitmemiş açılış çiti. Blok, dili belli olunca tek seferde belirir.
 */
export function hideHalfFence(text: string): string {
  const cut = text.lastIndexOf("\n");
  const last = text.slice(cut + 1);
  if (/^\s*`{1,2}$/.test(last)) return text.slice(0, cut + 1);
  const open = text.split("```").length % 2 === 0;
  if (open && /^\s*```[\w+#.-]*$/.test(last)) return text.slice(0, cut + 1);
  return text;
}

// Sütun genişliği tahmini (ch = 14px gövde yazısında "0" genişliği).
const BODY_BOLD = 1.05; // ilk sütun ve kalın yazı payı
const HEAD_SCALE = 12 / 14; // başlık 12px büyük harf
const HEAD_TRACK = 0.07; // 0.04em harf aralığı, ch cinsinden
const CELL_PAD_CH = 2; // 12px sağ boşluk
const WORD_CAP = 24; // çok uzun parça bu sınırda satıra bölünür
const CODE_CAP = 12; // satır içi kod her yerden bölünür; sütunu az genişletir
const MIN_CH = 3;

/** Bir kelimenin yaklaşık genişliği (ch): dar harf az, büyük ve geniş harf çok yer tutar. */
function wordWidth(word: string): number {
  let w = 0;
  for (const c of word) {
    if (/[iılj.,:;'!|]/.test(c) || c === "I") w += 0.5;
    else if (/[ftr()\-]/.test(c)) w += 0.7;
    else if (/[mwMW]/.test(c)) w += 1.45;
    else if (c !== c.toLowerCase()) w += 1.2;
    else w += 1;
  }
  return w;
}

/** Hücrenin görünen düz metni: markdown işaretleri atılır, bağlantıda ad, çıplak URL'de site adı (çip). */
const plainCell = (cell: string) =>
  cell
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/(?:www\.)?([^/\s)]+)\S*/g, "$1")
    .replace(/[*_`~]/g, "");

/** Hücredeki en geniş bölünmez parçanın genişliği (ch, sınırlı); `upper` başlıktaki büyük harf. */
function widestWord(cell: string, upper = false): number {
  let max = 0;
  const text = cell.replace(/`([^`]*)`/g, (_, code: string) => {
    max = Math.max(max, Math.min(CODE_CAP, [...code].length));
    return " ";
  });
  for (const word of plainCell(text).split(/\s+/)) {
    max = Math.max(max, wordWidth(upper ? word.toLocaleUpperCase("tr") : word));
  }
  return Math.min(WORD_CAP, max);
}

/**
 * Akan tablonun sütun genişlikleri (ch). Her sütun en uzun kelimesi sığacak kadar geniştir; kelime
 * harf ortasından bölünmez (başlık da kelime arasından satıra geçer). Tablo %100 genişlikte, artan yer
 * bu oranla dağılır; toplam sığmazsa tablo genişler ve sarmal yatay kayar. Gövdeden yalnız daha uzun bir kelime
 * gelirse o sütun genişler; başka durumda akış boyunca sütunlar kaymaz.
 */
export function columnWidths(title: string[], body: string[][] = []): number[] {
  return title.map((h, j) => {
    let word = widestWord(h, true) * (HEAD_SCALE + HEAD_TRACK);
    for (const r of body) word = Math.max(word, widestWord(r[j] ?? "") * BODY_BOLD);
    return Math.ceil(Math.max(word, MIN_CH) + CELL_PAD_CH);
  });
}
