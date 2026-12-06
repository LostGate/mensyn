// Bilerek kapatma penceresi: canlı güncelleme ya da servis kapanışı başlayınca Claude süreçleri
// dışarıdan sonlandırılır. Bu pencerede kapanan oturum beklenen bir olaydır (log: bilgi); pencere
// dışında sonuçsuz çıkış beklenmediktir (log: uyarı).

/** Güncelleme betiği derleyip servisleri kapatana dek geçen süreyi örter (ölçülen ~3 dk). */
export const EXPECTED_EXIT_WINDOW_MS = 10 * 60_000;

let until = 0;

/** Kapanış başladı: bu andan sonra pencere boyunca süreç çıkışları beklenir. */
export function expectClaudeExit(now = Date.now(), windowMs = EXPECTED_EXIT_WINDOW_MS): void {
  until = now + windowMs;
}

export function claudeExitExpected(now = Date.now()): boolean {
  return now < until;
}

/** Yalnız testler. */
export function resetExpectedExit(): void {
  until = 0;
}
