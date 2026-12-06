// progress.mjs türleri (render kare ilerlemesi; ekip durum, web paneli).
export interface RenderIlerlemesi {
  /** Çıktı klasöründeki bütün kare dosyaları (devam kipinde önceki oturumdan kalanlar dahil). */
  bitenKare: number;
  /** Bu oturumda (iş slotu aldıktan sonra) yazılan kareler: hız yalnız bunlardan. */
  oturumKare: number;
  /** Bilinmiyorsa yok (uydurulmaz). */
  toplamKare?: number;
  /** Kare başı ortalama süre (ms). */
  kareMs?: number;
  /** Toplam ve hız biliniyorsa, iş duraklatılmamışsa. */
  kalanMs?: number;
  /** Tahmini bitiş anı (epoch ms). */
  bitis?: number;
  klasor?: string;
}
export function renderProgress(
  g: { cmd?: string; tur?: string; basladi?: string; duraklatildi?: unknown },
  now?: number,
): RenderIlerlemesi | undefined;
export function progressText(
  i: RenderIlerlemesi | undefined,
  durationText: (ms: number) => string,
): string;
export function secondsText(ms: number): string;
export function clockText(t: number): string;
