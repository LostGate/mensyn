// meter.mjs türleri (başlık çubuğu sistem göstergesi).
import type { PanelVerisi } from "./panel.mjs";

export const INTERVAL_MS: number;
export const HISTORY_MS: number;
export const HELPER_WAIT_MS: number;

export interface NazikCalisan {
  pid: number;
  etiket: string;
  rol?: string;
  sahip?: string;
  proje?: string;
  tur?: string;
  durum: "calisiyor" | "duraklatildi";
  /** CPU sıcaklığı yüzünden duraklatıldı/kısıldı: ölçülen değer ("99 °C"). */
  sicak?: string;
  /** Başka bir nedenle duraklatan (ör. öne alınan test). */
  duraklatan?: string;
  sureMs?: number;
}
export interface NazikOzeti {
  slot: number;
  calisan: NazikCalisan[];
  sirada: number;
}
/** Tek örnek (2 sn'de bir). Okunamayan değer null. */
export interface SistemOrnegi {
  t: number;
  makine: string;
  cpu: number | null;
  cpuC: number | null;
  cpuKaynak: string | null;
  gpu: number | null;
  gpuC: number | null;
  gpuAd: string | null;
  /** nazik.json: uyarı = sakin değer, tehlike = duraklatma eşiği; koruma kapalıysa null. */
  esik: { uyari: number | null; tehlike: number | null };
  nazik: NazikOzeti | null;
}
type Ham = {
  /** CPU % (sayaçtan doğrudan); yoksa u/b ham sayaç farkından hesaplanır. */
  y?: number | null;
  u?: number | null;
  b?: number | null;
  c?: number | null;
  kaynak?: string | null;
};

export function cpuPercent(
  prev: Ham | null | undefined,
  now: Ham | null | undefined,
): number | null;
export function cpuValue(
  prev: Ham | null | undefined,
  now: Ham | null | undefined,
): number | null;
export function gpuLine(
  line: string,
): { ad: string; yuzde: number | null; c: number | null } | null;
export const TYPEPERF_COUNTERS: string[];
export function typeperfReader(): {
  line(line: string): { yuzde: number | null; c: number | null } | null;
};
export function typeperfStream(
  onData: (v: { yuzde: number | null; c: number | null } | null) => void,
  intervalMs?: number,
): () => void;
export function nvidiaStream(
  onData: (v: { ad: string; yuzde: number | null; c: number | null } | null) => void,
  intervalMs?: number,
): () => void;
export function throttleSummary(v: PanelVerisi): NazikOzeti;

export interface Olcer {
  subscribe(fn: (o: SistemOrnegi) => void): () => void;
  history(): SistemOrnegi[];
  calisiyor(): boolean;
  /** "tp": typeperf, "ps": PowerShell yardımcısı. */
  kaynak(): "tp" | "ps";
  close(): void;
}
export function createMeter(o?: {
  intervalMs?: number;
  helperWaitMs?: number;
  helperFn?: () => {
    olcum: () => Promise<Ham>;
    sicaklik?: () => Promise<{ c: number | null; kaynak: string | null }>;
    close: () => void;
  };
  /** null: typeperf denenmez. */
  cpuFn?: typeof typeperfStream | null;
  gpuFn?: typeof nvidiaStream;
  panelFn?: () => PanelVerisi;
  cfgFn?: () => Record<string, unknown>;
  makine?: string;
  now?: () => number;
}): Olcer;
