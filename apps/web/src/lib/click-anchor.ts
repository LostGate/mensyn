// Tıklama çapası: sohbet alta yapışıkken kullanıcı akıştaki bir şeye tıklayıp boyunu değiştirirse
// (adım listesini açmak, kod bloğunu daraltmak, kartı genişletmek) içerik alta yeniden sabitlenmez;
// tıklanan öğe ekranda olduğu yerde kalır, içerik aşağı doğru açılır. Yoksa her tıklamada bütün
// sohbet açılan boy kadar yukarı kayardı.

/** Tıklamadan sonra boy değişimlerinin (açılma animasyonu dahil) tıklamaya sayıldığı süre. */
export const ANCHOR_MS = 600;
/** Alta bu kadar yakınsa sohbet yapışık sayılır (kaydırma dinleyicisiyle aynı eşik). */
export const ATTACHED_PX = 120;

export interface ClickAnchor {
  el: Element;
  /** Tıklama anında öğenin ekrandaki üst kenarı. */
  upper: number;
  bitis: number;
}

export function getAnchor(target: EventTarget | null, now: number): ClickAnchor | null {
  if (!(target instanceof Element)) return null;
  return { el: target, upper: target.getBoundingClientRect().top, bitis: now + ANCHOR_MS };
}

interface Scroll {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/**
 * Çapa geçerliyse tıklanan öğeyi yerinde tutar ve sohbetin hâlâ alta yapışık olup olmadığını
 * döndürür; çapa yoksa, süresi dolduysa ya da öğe akıştan çıktıysa null (çağıran alta sabitler).
 */
export function keepAnchor(
  scroll: Scroll,
  anchor: ClickAnchor | null,
  now: number,
): boolean | null {
  if (!anchor || now >= anchor.bitis || !anchor.el.isConnected) return null;
  const drift = anchor.el.getBoundingClientRect().top - anchor.upper;
  if (drift !== 0) scroll.scrollTop += drift;
  return scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < ATTACHED_PX;
}
