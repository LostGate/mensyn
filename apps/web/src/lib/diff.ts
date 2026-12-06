// Satır farkı (saf): satır düzeyinde en uzun ortak alt dizi (LCS). Değişikliklerin çevresindeki en
// çok BAGLAM ortak satır gösterilir, uzak ortak satırlar atlanır. Art arda silinen ve eklenen satır
// kümelerinin sayısı eşitse eşleşen satırlarda değişen karakter aralığı vurgulanır.
export interface DiffLine {
  tur: "ayni" | "sil" | "ekle";
  metin: string;
  /** Vurgulanacak [baş, son) karakter aralığı. */
  emphasis?: [number, number];
}

const CONTEXT = 3;
/** Bunun üstünde (satır × satır) LCS yerine ortak baş/son yaklaşımı (büyük dosyada donmasın). */
const LCS_MAX = 250_000;

const lines = (s: string) => (s === "" ? [] : s.replace(/\r\n/g, "\n").split("\n"));

/** Ham satır işlemleri (bağlam kırpılmadan). */
function operations(a: string[], b: string[]): DiffLine[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let last = 0;
  while (
    last < a.length - start &&
    last < b.length - start &&
    a[a.length - 1 - last] === b[b.length - 1 - last]
  )
    last++;
  const x = a.slice(start, a.length - last);
  const y = b.slice(start, b.length - last);
  const middle: DiffLine[] = [];
  if (x.length * y.length > LCS_MAX) {
    for (const m of x) middle.push({ tur: "sil", metin: m });
    for (const m of y) middle.push({ tur: "ekle", metin: m });
  } else {
    // L[i][j]: x[i..] ile y[j..] arasındaki LCS uzunluğu.
    const L = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        L[i]![j] = x[i] === y[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        middle.push({ tur: "ayni", metin: x[i]! });
        i++;
        j++;
      } else if (j >= y.length || (i < x.length && L[i + 1]![j]! >= L[i]![j + 1]!)) {
        middle.push({ tur: "sil", metin: x[i++]! });
      } else {
        middle.push({ tur: "ekle", metin: y[j++]! });
      }
    }
  }
  return [
    ...a.slice(0, start).map((m) => ({ tur: "ayni" as const, metin: m })),
    ...middle,
    ...a.slice(a.length - last).map((m) => ({ tur: "ayni" as const, metin: m })),
  ];
}

/** İki satır arasındaki değişen aralıklar: [eskiBaş, eskiSon], [yeniBaş, yeniSon]. */
function changedInterval(a: string, b: string): [[number, number], [number, number]] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let last = 0;
  while (
    last < a.length - start &&
    last < b.length - start &&
    a[a.length - 1 - last] === b[b.length - 1 - last]
  )
    last++;
  return [
    [start, a.length - last],
    [start, b.length - last],
  ];
}

/** Eşit sayıdaki silinen/eklenen kümelerinde satır satır değişen kısmı işaretler. */
function highlight(lines: DiffLine[]): void {
  let i = 0;
  while (i < lines.length) {
    if (lines[i]!.tur !== "sil") {
      i++;
      continue;
    }
    let s = i;
    while (s < lines.length && lines[s]!.tur === "sil") s++;
    let e = s;
    while (e < lines.length && lines[e]!.tur === "ekle") e++;
    if (s - i === e - s) {
      for (let k = 0; k < s - i; k++) {
        const del = lines[i + k]!;
        const add = lines[s + k]!;
        const [v0, v1] = changedInterval(del.metin, add.metin);
        if (v0[0] < v0[1]) del.emphasis = v0;
        if (v1[0] < v1[1]) add.emphasis = v1;
      }
    }
    i = e;
  }
}

export function diffLines(old: string, newValue: string): DiffLine[] {
  const all = operations(lines(old), lines(newValue));
  highlight(all);
  // Bağlam: değişen satıra en çok BAGLAM uzaklıktaki ortak satırlar kalır.
  const changed = all.map((s) => s.tur !== "ayni");
  return all.filter((s, i) => {
    if (s.tur !== "ayni") return true;
    for (let d = 1; d <= CONTEXT; d++) if (changed[i - d] || changed[i + d]) return true;
    return false;
  });
}

/** Eklenen ve silinen satır sayısı. */
export function lineDifference(old: string, newValue: string): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const s of operations(lines(old), lines(newValue))) {
    if (s.tur === "ekle") add++;
    else if (s.tur === "sil") del++;
  }
  return { add, del };
}
