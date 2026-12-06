// Makineye göre önerilen çalışan (ajan) sayısı. Saf hesap; makine değerlerini çağıran verir
// (web: /api/team/recommendation, node:os). Sabitler tahmin değil, canlı ekipte ölçüldü:
//
// Ölçüm (2026-12-05, canlı ekip: 6 Claude Code terminali, ~10 sn aralıkla iki pencere, her terminalin
// süreç ağacı; 31,7 GB RAM, 16 mantıksal çekirdek; docs/decisions.md):
// - Boşta bekleyen terminal: ~285 MB çalışma kümesi (270–295), ~455 MB taahhüt; CPU bir çekirdeğin ~%0,7'si.
// - Çalışan terminal (araçları ve alt süreçleriyle): çalışma kümesi ortanca ~580–715 MB, kendi süreci
//   tepe ~700 MB, taahhüt tepe ~880 MB; CPU ortalama bir çekirdeğin ~%19'u, 10 sn'lik tepe ~%66'sı.
// - Ağır iş (tip denetimi, web derlemesi, deneme yığını) boş RAM'i 1,3–1,9 GB düşürdü; makinede aynı
//   anda tek koşar (throttle): ajan sayısıyla çarpılmaz, bir kez ayrılır (3 GB: ölçülenin üstüne pay).
import { WORKER_COUNT_MAX, WORKER_COUNT_MIN } from "./kurulum";

/** Çalışan bir ajanın RAM payı (GB): ölçülen taahhüt tepesi, yukarı yuvarlanmış. */
export const AGENT_RAM_GB = 0.9;
/** Boşta bekleyen ajanın RAM payı (GB): şu anki ekibin kullandığını ayırmak için. */
export const AGENT_IDLE_RAM_GB = 0.3;
/** Çalışan bir ajanın CPU payı (çekirdek): ölçülen 10 sn'lik tepe, yukarı yuvarlanmış. */
export const AGENT_CPU_CORES = 0.7;
/** Tek ağır iş (tam test, derleme) için ayrılan RAM (GB): ölçülen düşüşün üstü. */
export const HEAVY_JOB_RAM_GB = 3;
/** Sistem, arayüz ve tek ağır iş için ayrılan çekirdek payı (en az 2 çekirdek). */
export const CPU_RESERVE_SHARE = 0.25;
/** Toplam RAM'den boş bırakılan pay (takas başlamasın). */
export const RAM_HEADROOM_SHARE = 0.1;

export interface MachineReading {
  totalRamGb: number;
  /** Şu an boş RAM (diğer programların anlık yükünü taşır). */
  freeRamGb: number;
  logicalCores: number;
  /** Şu anki ekip büyüklüğü (boş RAM'e ekibin kendi payı geri eklenir). */
  currentCount: number;
}

export interface TeamRecommendation {
  count: number;
  /** Sayıyı belirleyen: RAM, işlemci, ya da üst/alt sınır. */
  limitedBy: "ram" | "cpu" | "max" | "min";
  /** RAM'in ve işlemcinin tek başına kaldırdığı ajan sayısı (sınırlanmamış). */
  byRam: number;
  byCpu: number;
  /** Ekip dışındaki programların şu an kullandığı RAM (GB). */
  otherRamGb: number;
}

export function recommendWorkerCount(m: MachineReading): TeamRecommendation {
  const teamNow = m.currentCount * AGENT_IDLE_RAM_GB;
  const otherRamGb = Math.max(0, m.totalRamGb - m.freeRamGb - teamNow);
  const ramBudget = m.totalRamGb * (1 - RAM_HEADROOM_SHARE) - otherRamGb - HEAVY_JOB_RAM_GB;
  const byRam = Math.max(0, Math.floor(ramBudget / AGENT_RAM_GB));
  const cpuBudget = m.logicalCores - Math.max(2, m.logicalCores * CPU_RESERVE_SHARE);
  const byCpu = Math.max(0, Math.floor(cpuBudget / AGENT_CPU_CORES));
  const raw = Math.min(byRam, byCpu);
  const count = Math.min(WORKER_COUNT_MAX, Math.max(WORKER_COUNT_MIN, raw));
  const limitedBy =
    raw >= WORKER_COUNT_MAX
      ? "max"
      : raw < WORKER_COUNT_MIN
        ? "min"
        : byRam <= byCpu
          ? "ram"
          : "cpu";
  return { count, limitedBy, byRam, byCpu, otherRamGb };
}
