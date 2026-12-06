// Ekip terminalinde piksel bazlı yumuşak kaydırma için saf hesap. xterm yalnız tam satır kaydırır;
// teker/dokunmatik pikselleri biriktirilir, tam satırlar xterm'e (scrollLines), kalan kesir CSS
// kaydırmasına gider. Görünen kaydırma hedefe her karede yaklaşır (atalet hissi).

export interface ScrollState {
  /** Hedef kesir (px): pozitif → içerik aşağı (geçmişe doğru), |hedef| < satır yüksekliği. */
  hedef: number;
  /** Ekrandaki kesir (px), hedefe yaklaşır. */
  visible: number;
}

/** Bir karede hedefe kalan yolun bu kadarı alınır (60 Hz'de ~120 ms'de oturur). */
export const APPROACH = 0.3;

/**
 * Tekerden gelen piksel farkını (deltaY: + aşağı/ileri) biriktirir. Dönen `satir` xterm'e
 * scrollLines ile verilir (+ ileri); sınırda (en üst/en alt) biriken kesir sıfırlanır.
 */
export function accumulate(
  d: ScrollState,
  deltaY: number,
  h: number,
  limit: { top: boolean; atBottom: boolean },
): { durum: ScrollState; satir: number } {
  // İçerik deltaY yönünün tersine kayar: hedef (+ = geçmiş) = önceki − deltaY.
  let target = d.hedef - deltaY;
  let visible = d.visible;
  let line = 0;
  while (target >= h) {
    target -= h;
    visible -= h;
    line--;
  }
  while (target <= -h) {
    target += h;
    visible += h;
    line++;
  }
  // Geçmişin başında yukarı, en altta aşağı gidilmez: kesir de satır da birikmez.
  if ((limit.top && (line < 0 || target > 0)) || (limit.atBottom && (line > 0 || target < 0))) {
    return { durum: { hedef: 0, visible: d.visible }, satir: 0 };
  }
  // Kare çizilmezken (arka plan) görünen kayma birikmesin: en çok iki satır geride kalır.
  visible = Math.max(-2 * h, Math.min(2 * h, visible));
  return { durum: { hedef: target, visible }, satir: line };
}

/** Tekerlek durunca kesir en yakın satıra oturur: satır atlanacaksa `satir` döner. */
export function snapTo(d: ScrollState, h: number): { durum: ScrollState; satir: number } {
  if (d.hedef > h / 2) return { durum: { hedef: 0, visible: d.visible - h }, satir: -1 };
  if (d.hedef < -h / 2) return { durum: { hedef: 0, visible: d.visible + h }, satir: 1 };
  return { durum: { hedef: 0, visible: d.visible }, satir: 0 };
}

/** Bir kare ilerlet; yarım pikselden yakınsa hedefe oturur. */
export function step(d: ScrollState): ScrollState {
  const diff = d.hedef - d.visible;
  if (Math.abs(diff) < 0.5) return { hedef: d.hedef, visible: d.hedef };
  return { hedef: d.hedef, visible: d.visible + diff * APPROACH };
}

/** Teker olayının pikseli (satır/sayfa kipleri de çevrilir). */
export function wheelPixel(e: { deltaY: number; deltaMode: number }, h: number, rows: number) {
  return e.deltaMode === 1 ? e.deltaY * h : e.deltaMode === 2 ? e.deltaY * h * rows : e.deltaY;
}

/** Yeni çıktı kayması: önceki kaymadan kalan + yeni satırlar; en çok `enCok` satır. */
export function flowStart(remainingPx: number, newLine: number, h: number, most = 3): number {
  return Math.min(remainingPx + newLine * h, most * h);
}
