// Görev durum makinesi — PLAN.md bölüm 5 ve 9.4. Saf fonksiyonlar; veritabanına dokunmaz.
// Bu dosya korumalı çekirdeğin parçasıdır (PLAN bölüm 10): geçiş kuralları yalnızca `kritik` onayla değişir.
import type { TaskSize, TaskStatus } from "@workspace/shared";

/** Her durumdan gidilebilecek durumlar. */
export const TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  talep: ["netlestirme", "iptal"],
  netlestirme: ["planlama", "engellendi", "kota_bekliyor", "duraklatildi", "iptal"],
  planlama: ["plan_onayi", "kuyruk", "engellendi", "kota_bekliyor", "duraklatildi", "iptal"],
  plan_onayi: ["kuyruk", "planlama", "iptal"],
  // kuyruk → planlama: Direktör boyutu değiştirince yeniden planlanır.
  kuyruk: ["yurutme", "planlama", "duraklatildi", "iptal"],
  yurutme: ["kalite_kontrol", "engellendi", "kota_bekliyor", "duraklatildi", "iptal"],
  kalite_kontrol: ["teslim", "yurutme", "engellendi", "kota_bekliyor", "duraklatildi", "iptal"],
  teslim: ["karar", "engellendi", "iptal"],
  karar: ["kapandi", "yurutme", "engellendi", "iptal"],
  // kapandi → yurutme: yalnızca birleştirilmiş işe teslim sonrası revize (`revize` komutu denetler).
  kapandi: ["yurutme"],
  duraklatildi: ["kuyruk", "yurutme", "kalite_kontrol", "netlestirme", "planlama", "iptal"],
  engellendi: ["yurutme", "netlestirme", "planlama", "kuyruk", "karar", "iptal"],
  kota_bekliyor: ["netlestirme", "planlama", "yurutme", "kalite_kontrol", "iptal"],
  iptal: [],
};

/** Direktör'ün Duraklat düğmesinin geçerli olduğu durumlar. */
export const PAUSABLE: readonly TaskStatus[] = [
  "kuyruk",
  "yurutme",
  "kalite_kontrol",
  "netlestirme",
  "planlama",
];

/** Claude çağrısı yapılan, kota hatası alabilecek durumlar. */
export const CLAUDE_CALL_STATUSES: readonly TaskStatus[] = [
  "netlestirme",
  "planlama",
  "yurutme",
  "kalite_kontrol",
];

/** Kapanmış durumlar: akış kendiliğinden ilerlemez (kapandi yalnızca revizeyle yeniden açılır). */
export function isTerminal(status: TaskStatus): boolean {
  return status === "kapandi" || status === "iptal";
}

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class InvalidTransitionError extends Error {
  constructor(
    public readonly from: TaskStatus,
    public readonly to: TaskStatus,
    reason?: string,
  ) {
    super(`Invalid status transition: ${from} → ${to}${reason ? ` (${reason})` : ""}`);
    this.name = "InvalidTransitionError";
  }
}

export function assertTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(from, to);
  }
}

/** Planlama bitince görev nereye gider? Yalnızca büyük görevler plan onayı bekler. */
export function afterPlanning(size: TaskSize): "kuyruk" | "plan_onayi" {
  // Direktör kararı (2026-09-26): plan onayı yalnızca büyük işlerde istenir; küçük ve orta işler
  // plan hazır olunca başlar (plan sohbete bilgi olarak düşer, Direktör durdurabilir/yönlendirebilir).
  return size === "buyuk" ? "plan_onayi" : "kuyruk";
}

/** Plan onayı kararı. */
export function afterPlanDecision(decision: "onaylandi" | "revize" | "reddedildi"): TaskStatus {
  switch (decision) {
    case "onaylandi":
      return "kuyruk";
    case "revize":
      return "planlama";
    case "reddedildi":
      return "iptal";
  }
}

/**
 * KG sonucu. Başarısızsa deneme sayısına bakılır: `attempt` bu KG turundan sonraki toplam deneme.
 * maxAttempts (varsayılan 2) aşılınca `engellendi` (bölüm 5 kuralları).
 */
export function afterQualityCheck(
  passed: boolean,
  attempt: number,
  maxAttempts: number,
): "teslim" | "yurutme" | "engellendi" {
  if (passed) return "teslim";
  return attempt < maxAttempts ? "yurutme" : "engellendi";
}

/** Teslim kararı (bölüm 5, adım 9). */
export function afterDeliveryDecision(decision: "onaylandi" | "revize" | "reddedildi"): TaskStatus {
  switch (decision) {
    case "onaylandi":
      return "kapandi";
    case "revize":
      return "yurutme";
    case "reddedildi":
      return "kapandi";
  }
}

/** Duraklatma veya kota beklemesi sonrası dönülecek durum geçerli mi? */
export function canResumeTo(from: "duraklatildi" | "kota_bekliyor", to: TaskStatus): boolean {
  return canTransition(from, to);
}
