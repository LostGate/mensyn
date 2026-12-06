// Ekip terminalinde "yeni satır solarak belirsin" efekti için saf hesap. xterm tek tuvale çizdiğinden
// satır animasyonu yok; yeni satırların üstüne kısa ömürlü bir örtü konur. Claude Code alt kısmı
// (giriş kutusu, durum satırı) yerinde yeniden çizer: yalnız imleç gerçekten aşağı indiyse (içerik
// eklendiyse) efekt çalışır, yerinde güncellenen satırlarda çalışmaz (titreme olmasın).

export interface LineReader {
  /** Mutlak satırın metni (sondaki boşluk kırpılmış). */
  satir(abs: number): string;
}

/** Giriş kutusunun üst çizgisini en fazla bu kadar satır yukarıda ara. */
const SEARCH = 10;

/** Claude Code giriş kutusunun üst çizgisi: "────…" ile başlayan uzun satır. */
function isLine(s: string): boolean {
  return s.length >= 8 && s.startsWith("────");
}

/**
 * Yeni eklenen satırların görünür alandaki aralığı ([ilk, son), görünüm satırı) ya da null.
 * onceImlec/sonraImlec: yazmadan önce/sonra imlecin mutlak satırı (baseY + cursorY).
 */
export function newLines(
  reader: LineReader,
  o: { beforeCursor: number; afterCursor: number; viewportY: number; baseY: number; rows: number },
): { first: number; son: number } | null {
  const n = o.afterCursor - o.beforeCursor;
  // Kullanıcı yukarı kaydırmışsa ya da ekran baştan çizildiyse (reset, büyük sıçrama) efekt yok.
  if (n < 1 || n > Math.floor(o.rows / 2) || o.viewportY !== o.baseY) return null;
  // Giriş kutusu: imleçten yukarı ilk iki çizginin üsttekisi (kutu iki çizgi arasında).
  let upper = o.afterCursor;
  let found = 0;
  for (let abs = o.afterCursor; abs >= Math.max(0, o.afterCursor - SEARCH); abs--) {
    if (!isLine(reader.satir(abs))) continue;
    upper = abs;
    if (++found === 2) break;
  }
  const last = upper - o.viewportY;
  const first = Math.max(0, last - n);
  return last > first ? { first, son: last } : null;
}
