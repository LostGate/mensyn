// Teslim listesinin sanallaştırılması (saf hesap; bileşen ve testler). Tarih grupları satırlara açılır:
// başlık satırı + ızgarada sütun sayısı kadar dosyalık satırlar (listede dosya başına bir satır).
// Yalnız görünür alandaki (artı tampon) satırlar çizilir; 350+ dosyada DOM birkaç düzine öğede kalır.

export interface VirtualGroup<T> {
  /** Grup anahtarı (başlık yoksa null: tek düz liste). */
  grup: string | null;
  files: T[];
}

export type VirtualLine<T> =
  | { tur: "baslik"; anahtar: string; grup: string; sayi: number; upper: number; height: number }
  | {
      tur: "ogeler";
      anahtar: string;
      grup: string | null;
      files: T[];
      /** Satırın ilk dosyasının düz listedeki sırası. */
      firstIndex: number;
      /** Grubun ilk / son satırı mı (liste görünümünde çerçeve köşeleri için). */
      first: boolean;
      son: boolean;
      upper: number;
      height: number;
    };

export interface Measures {
  sutun: number;
  /** Bir dosya satırının yüksekliği (ızgarada kart, listede satır). */
  oge: number;
  /** Başlık satırı (başlık + altındaki boşluk dahil). */
  baslik: number;
  /** Izgara satırları arası boşluk. */
  rowGap: number;
  /** Gruplar arası boşluk (grubun son satırından sonra). */
  groupInterval: number;
}

/** auto-fill, minmax(min, 1fr) ile aynı sütun sayısı: (genişlik + aralık) / (min + aralık). */
export function columnCount(width: number, min = 184, interval = 4): number {
  return Math.max(1, Math.floor((width + interval) / (min + interval)));
}

export function setupLines<T>(
  groups: VirtualGroup<T>[],
  o: Measures,
): { satirlar: VirtualLine<T>[]; toplam: number } {
  const lines: VirtualLine<T>[] = [];
  let upper = 0;
  let index = 0;
  for (const g of groups) {
    if (g.grup) {
      lines.push({
        tur: "baslik",
        anahtar: `b:${g.grup}`,
        grup: g.grup,
        sayi: g.files.length,
        upper,
        height: o.baslik,
      });
      upper += o.baslik;
    }
    const step = Math.max(1, o.sutun);
    for (let i = 0; i < g.files.length; i += step) {
      const last = i + step >= g.files.length;
      const height = o.oge + (last ? o.groupInterval : o.rowGap);
      lines.push({
        tur: "ogeler",
        anahtar: `o:${g.grup ?? ""}:${i}`,
        grup: g.grup,
        files: g.files.slice(i, i + step),
        firstIndex: index + i,
        first: i === 0,
        son: last,
        upper,
        height,
      });
      upper += height;
    }
    index += g.files.length;
  }
  return { satirlar: lines, toplam: upper };
}

/** `ust`e göre sıralı satırlarda `y`yi içeren satırın sırası (ikili arama). */
function findLine<T>(lines: VirtualLine<T>[], y: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lines[mid]!.upper <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Çizilecek satırların [baş, son] aralığı (son dahil); boş listede [0, -1]. */
export function visibleInterval<T>(
  lines: VirtualLine<T>[],
  scrolling: number,
  height: number,
  buffer = 600,
): [number, number] {
  if (lines.length === 0) return [0, -1];
  return [
    findLine(lines, Math.max(0, scrolling - buffer)),
    findLine(lines, scrolling + height + buffer),
  ];
}

/** Düz listedeki `index`. dosyayı taşıyan satır. */
export function itemLine<T>(lines: VirtualLine<T>[], index: number): VirtualLine<T> | null {
  for (const s of lines)
    if (s.tur === "ogeler" && index >= s.firstIndex && index < s.firstIndex + s.files.length)
      return s;
  return null;
}

/**
 * Yapışkan başlık: kaydırılan konumda hangi grubun başlığı üstte durur ve bir sonraki başlık yaklaşınca
 * ne kadar yukarı itilir (≤ 0 px). Başlık kendi yerinde görünüyorsa null.
 */
export function stickyHeader<T>(
  lines: VirtualLine<T>[],
  scrolling: number,
): { grup: string; sayi: number; drift: number } | null {
  let current: Extract<VirtualLine<T>, { tur: "baslik" }> | null = null;
  let next: Extract<VirtualLine<T>, { tur: "baslik" }> | null = null;
  for (const s of lines) {
    if (s.tur !== "baslik") continue;
    if (s.upper <= scrolling) current = s;
    else {
      next = s;
      break;
    }
  }
  if (!current || scrolling <= current.upper) return null;
  const drift = next ? Math.min(0, next.upper - scrolling - current.height) : 0;
  return { grup: current.grup, sayi: current.sayi, drift };
}
