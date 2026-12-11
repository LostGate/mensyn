// calisma teslim ve ekip durum (TypeScript) için queue.mjs türleri; yalnız dışarıdan kullanılanlar.
export interface SiraGirisi {
  dosya: string;
  pid: number;
  baslangic?: number;
  cmd?: string;
  /** Okunur kısa ad (ör. "cad calistir motor.py"). */
  etiket?: string;
  /** Başlatan rol (WORKSPACE_ROLE). */
  rol?: string;
  /** Proje (çalışma klasöründen). */
  proje?: string;
  /** "kullanici": kullanıcının elle istediği iş (`nazik calistir --kullanici`). */
  sahip?: string;
  tur?: string;
  /** "gpu": Blender/Cycles render ya da GPU testi (ayrı slot); yoksa CPU. */
  havuz?: string;
  /** İşin teslim anı (ISO): son ana 6 saatten az kalınca test duraklatması ~5 dk ile sınırlanır. */
  sonAn?: string;
  /** Testlerin bu işi şimdiye dek duraklattığı toplam süre (ms). */
  testDurakMs?: number;
  /** Süren duraklatmanın nedeni: "test" | "kullanici" | "odak". */
  durakTuru?: string;
  oncelik?: number;
  basladi?: string;
  sirayaGiris?: string;
  duraklatildi?: string;
  duraklatan?: string;
  /** Boşta kalıp slotu bıraktığı an (ISO; idle.mjs): iş sürüyor ama slot saymaz. */
  birakti?: string;
  /** Bırakırken boşta geçen süre (ms). */
  bostaMs?: number;
  /** Bıraktığında başlatan Claude Code oturumu kapalıydı. */
  sahipOldu?: boolean;
  /** Çalışan işin şu anki boşluğunun başladığı an (ISO; etkinse yok). */
  bostaBasi?: string;
  v?: number;
}
export interface SiraDurumGirisi extends SiraGirisi {
  calisiyor: boolean;
  /** Bekleyenin kendi havuzundaki sıra numarası (1 tabanlı). */
  yer?: number;
}
export const QUEUE_DIR: () => string;
export function entries(dir?: string): SiraGirisi[];
/** Slot: sayı (CPU slotu; GPU 1) ya da havuz başına. */
export type Slotlar = number | { cpu?: number; gpu?: number };
export function poolOf(g: Pick<SiraGirisi, "havuz">): "cpu" | "gpu";
export function queueStatus(queue: SiraGirisi[], slot?: Slotlar): SiraDurumGirisi[];
export function enqueue(
  entry: {
    pid: number;
    baslangic?: number;
    cmd: string;
    oncelik?: number;
    etiket?: string;
    rol?: string;
    proje?: string;
  },
  dir?: string,
): string;
export function waitForSlotSync(
  file: string,
  o: {
    isAlive: (g: SiraGirisi) => boolean;
    say: (m: string) => void;
    intervalMs?: number;
    dir?: string;
    /** İşlevse her yoklamada çağrılır (beklerken değişen ayar hemen geçerli). */
    slot?: Slotlar | (() => Slotlar);
    maxWaitMs?: number;
    odak?: () => boolean;
  },
): boolean;
export function dequeue(file: string): void;
export function releasedEntries(queue: SiraGirisi[]): SiraGirisi[];
export function readEntry(file: string): Omit<SiraGirisi, "dosya"> | null;
export function configSlot(path?: string): number;
/** Ayar dosyasındaki havuz slotları (her çağrıda okunur); dosya bozuksa hata. */
export function configSlots(path?: string): {
  cpu: number;
  gpu: number;
  test: number;
  oto?: OtoSlot;
};
/** Dinamik slotun açıklaması (ayarda otoSlot: true). */
export type OtoSlot = { aktif: number; hedef: number; neden: string };
/** Ayardan havuz slotları; otoSlot: true ise CPU/test dinamik. */
export function currentSlots(
  cfg: unknown,
  o?: { dir?: string; write?: boolean; now?: number },
): { cpu: number; gpu: number; test: number; oto?: OtoSlot };
export function readableLabel(cmd: string | undefined): string;
export function projectName(cwd: string | undefined): string | undefined;
