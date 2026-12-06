// panel.mjs türleri ("Arkada ne var" paneli: web uç noktası ve masaüstü görev çubuğu).
import type { RenderIlerlemesi } from "./progress.mjs";
import type { OdakDurumu } from "./focus.mjs";

export interface PanelIsi {
  pid: number;
  /** Okunur kısa ad (ör. "npm run build"). */
  etiket: string;
  /** Tam komut satırı (ya da sarmalayanın etiketi). */
  cmd?: string;
  /** Etiketli işte gerçek komut (cmd etiketi tutar). */
  komut?: string;
  /** Çıktı günlüğünün adı (`<ms>-<pid>.log`, output-log.mjs). */
  log?: string;
  /** Rolsüz işin kaynağı: "sistem" (ör. günlük tam test). */
  kaynak?: string;
  rol?: string;
  proje?: string;
  /** "kullanici": kullanıcının elle başlattığı iş. */
  sahip?: string;
  tur?: string;
  oncelik?: number;
  /** Geçmişten tahmini süre (son koşuların medyanı) ve kaç koşudan. */
  tahminMs?: number;
  kosu?: number;
  /** Tahmin yalnız düşen koşulardan (hiç başarılı koşu yok). */
  tahminDusen?: boolean;
}
export interface PanelCalisan extends PanelIsi {
  durum: "calisiyor" | "duraklatildi";
  duraklatan?: string;
  /** CPU sıcaklığı yüzünden duraklatıldı (test işinde kısıldı): ölçülen değer, ör. "99 °C". */
  sicak?: string;
  /** Başlama anı (ms). */
  basladi?: number;
  sureMs?: number;
  /** Kalan süre: render karelerinden ya da (tahmin aşılmadıysa) geçmişten. */
  kalanMs?: number;
  /** Kare dizili render ise çıktı klasöründen ölçülen ilerleme. */
  ilerleme?: RenderIlerlemesi;
  /** CPU'suz ve çıktısız geçen süre (etkinse yok). */
  bostaMs?: number;
}
export interface PanelSiradaki extends PanelIsi {
  yer?: number;
  beklemeMs?: number;
  /** Başlamasına tahmini süre (önündekilerin hepsinin tahmini varsa). */
  basliyorMs?: number;
}
export interface PanelBirakan extends PanelIsi {
  birakti?: string;
  bostaMs?: number;
  sahipOldu?: boolean;
}
export interface PanelBiten {
  etiket: string;
  cmd?: string;
  /** Etiketli işte gerçek komut (cmd etiketi tutar). */
  komut?: string;
  tur?: string;
  proje?: string;
  rol?: string;
  kaynak?: string;
  sahip?: string;
  log?: string;
  sureMs: number;
  /** Çıkış kodu (0 başarılı); eski kayıtta null. */
  kod: number | null;
  /** Bitiş anı (ms). */
  bitti: number;
}
export interface PanelVerisi {
  slot: number;
  calisan: PanelCalisan[];
  sirada: PanelSiradaki[];
  birakilan: PanelBirakan[];
  /** Son biten işler, en yeni önce. */
  biten: PanelBiten[];
  odak: OdakDurumu;
  now: number;
}
export function panelData(o?: {
  dir?: string;
  historyPath?: string;
  now?: number;
  slot?: number;
  isAlive?: (pid: number) => boolean;
  odak?: OdakDurumu;
  ilerleme?: (g: unknown, now: number) => RenderIlerlemesi | undefined;
  finishedCount?: number;
}): PanelVerisi;
