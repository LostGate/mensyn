// İlk açılış kontrol listesi (2026-12-09): ham sinyaller → dört madde ve durumları (saf).
// Sinyalleri sunucu toplar (setup-checklist-server.ts); bekleme süresini istemci tutar, uzun süren
// bekleme "takıldı"ya döner. Sıra önemlidir: takılan ilk maddenin çözümü kartta gösterilir.

export type ChecklistItemId = "claude" | "trust" | "coordinator" | "workers";
export type ChecklistState = "ready" | "waiting" | "stuck";
/** Kartın tek düğmesi: giriş penceresi, koordinatörü başlat, terminalleri yenile. */
export type ChecklistAction = "signin" | "start" | "retry";
/** Takılma nedeni (metin seçimi). */
export type StuckReason =
  "signin" | "trust" | "trustBroken" | "coordinatorDown" | "coordinatorSlow" | "workersSlow";
/** Bekleme nedeni (alt metin seçimi). */
export type WaitReason = "afterSignin" | "granting" | "starting" | "afterCoordinator" | "opening";

export interface ChecklistSignals {
  /** Claude Code girişi var mı (`~/.claude/.credentials.json`). */
  signedIn: boolean;
  /** Mensyn kökü (ya da üst klasörü) Claude Code'da güvenilir mi (shared claude-trust trustStatus). */
  trusted: boolean;
  /** `~/.claude.json` okunabildi mi (bozuksa false); yoksa okunabilir sayılır. */
  trustReadable?: boolean;
  /** Kurulumda güvene onay verildi: koordinatör güveni kendisi yazar, kısa süre beklenir. */
  trustConsent?: boolean;
  /** up: kalp atışı taze; starting: hiç atış yok; down: atış eskidi. */
  coordinator: "up" | "starting" | "down";
  /** Ayardaki çalışan sayısı ve terminali açık olanlar. */
  workers: { total: number; open: number };
}

export interface ChecklistItem {
  id: ChecklistItemId;
  state: ChecklistState;
  wait?: WaitReason;
  stuck?: StuckReason;
  action?: ChecklistAction;
  /** Yalnız çalışanlar: n/toplam. */
  count?: { ready: number; total: number };
}

export interface ChecklistView {
  items: ChecklistItem[];
  readyCount: number;
  allReady: boolean;
  /** Kartta çözümü gösterilen madde (takılan ilk madde); yoksa null. */
  focus: ChecklistItem | null;
}

/** Bu kadar bekleyen madde takıldı sayılır. */
export const STUCK_AFTER_MS: Record<"trust" | "coordinator" | "workers", number> = {
  trust: 60_000,
  coordinator: 90_000,
  workers: 120_000,
};

/** Maddenin ne zamandır hazır olmadığı (ms); istemci tutar, bilinmiyorsa 0. */
export type WaitingFor = Partial<Record<ChecklistItemId, number>>;

export function checklistItems(s: ChecklistSignals, waitingFor: WaitingFor = {}): ChecklistItem[] {
  const claude: ChecklistItem = s.signedIn
    ? { id: "claude", state: "ready" }
    : { id: "claude", state: "stuck", stuck: "signin", action: "signin" };

  const slow = (id: keyof typeof STUCK_AFTER_MS) => (waitingFor[id] ?? 0) >= STUCK_AFTER_MS[id];

  // Güven sorusu giriş penceresinde gelir: giriş yokken önce o beklenir. Bozuk ayar dosyası her
  // durumda takıldıdır; kurulumda onay verildiyse koordinatörün güveni yazması bir süre beklenir.
  let trust: ChecklistItem;
  if (s.trusted) trust = { id: "trust", state: "ready" };
  else if (s.trustReadable === false)
    trust = { id: "trust", state: "stuck", stuck: "trustBroken", action: "signin" };
  else if (!s.signedIn) trust = { id: "trust", state: "waiting", wait: "afterSignin" };
  else if (s.trustConsent && !slow("trust"))
    trust = { id: "trust", state: "waiting", wait: "granting" };
  else trust = { id: "trust", state: "stuck", stuck: "trust", action: "signin" };

  let coordinator: ChecklistItem;
  if (s.coordinator === "up") coordinator = { id: "coordinator", state: "ready" };
  else if (s.coordinator === "down")
    coordinator = { id: "coordinator", state: "stuck", stuck: "coordinatorDown", action: "start" };
  else if (slow("coordinator"))
    coordinator = { id: "coordinator", state: "stuck", stuck: "coordinatorSlow", action: "start" };
  else coordinator = { id: "coordinator", state: "waiting", wait: "starting" };

  // Güven yokken terminaller güven sorusunda durur: açık görünseler de hazır sayılmaz.
  const total = Math.max(0, s.workers.total);
  const ready = s.trusted ? Math.min(total, Math.max(0, s.workers.open)) : 0;
  const count = { ready, total };
  let workers: ChecklistItem;
  if (ready >= total) workers = { id: "workers", state: "ready", count };
  else if (coordinator.state !== "ready" || !s.trusted)
    workers = { id: "workers", state: "waiting", wait: "afterCoordinator", count };
  else if (slow("workers"))
    workers = { id: "workers", state: "stuck", stuck: "workersSlow", action: "retry", count };
  else workers = { id: "workers", state: "waiting", wait: "opening", count };

  return [claude, trust, coordinator, workers];
}

export function checklistView(s: ChecklistSignals, waitingFor: WaitingFor = {}): ChecklistView {
  const items = checklistItems(s, waitingFor);
  const readyCount = items.filter((i) => i.state === "ready").length;
  return {
    items,
    readyCount,
    allReady: readyCount === items.length,
    focus: items.find((i) => i.state === "stuck") ?? null,
  };
}

/** settings tablosundaki anahtar ve değerleri: active = kart açık, done = kapandı. */
export const CHECKLIST_SETTING_KEY = "setup_checklist";
export type ChecklistFlag = "active" | "done";

/**
 * Bayrak hiç yazılmamışken: yeni kurulum (karşılama bitmemiş ya da hiç görev yok) kartı açar,
 * süregelen kurulum kapalı başlar (güncellemeyle gelen kart eski kullanıcıya çıkmaz).
 */
export function initialFlag(onboardingDone: boolean, hasTasks: boolean): ChecklistFlag {
  return !onboardingDone || !hasTasks ? "active" : "done";
}
