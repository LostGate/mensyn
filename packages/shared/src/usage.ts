// Claude Max kullanım göstergesi: koordinatörün yazdığı anlık görüntü ve arayüzün türettiği görünüm.
// Kaynak: Agent SDK'nın deneysel `usage_EXPERIMENTAL…` yöntemi (Claude Code `/usage` verisi); alttaki
// claude.ai kullanım uç noktası belgelenmemiştir. Eski veri yüzde olarak gösterilmez ("bilinmiyor").

/** `settings` anahtarları. */

/** Bu yüzdeye ulaşan pencere için sohbete (pencere başına) tek bildirim düşer. */
export const USAGE_WARN_PERCENT = 80;
/** Bu süreden yeni görüntü "kesin", bundan eski ama FRESH içindeki "son bilinen" sayılır. */
export const USAGE_LIVE_MINUTES = 10;
/** Bu süreden eski görüntünün yüzdesi gösterilmez. */
export const USAGE_FRESH_MINUTES = 60;

export interface UsageWindow {
  /** 0–100; sunucu vermediyse null. */
  utilization: number | null;
  /** ISO 8601; sunucu vermediyse null. */
  resetsAt: string | null;
}

export interface UsageSnapshot {
  fetchedAt: string;
  subscription: string | null;
  session: UsageWindow | null;
  week: UsageWindow | null;
}

/** Yoklama durumu: son deneme, son hata ve geri çekilme. */
export interface UsagePollState {
  lastAttemptAt: string;
  nextAttemptAt: string;
  failures: number;
  lastError: string | null;
}

export type UsageState = "kesin" | "son_bilinen" | "sifirlandi" | "bilinmiyor";

export interface UsageWindowView {
  percent: number | null;
  resetsAt: string | null;
  state: UsageState;
}

export interface UsageView {
  session: UsageWindowView;
  week: UsageWindowView;
  /** Görüntünün yaşı (dakika); görüntü yoksa null. */
  ageMinutes: number | null;
}

function windowView(
  w: UsageWindow | null | undefined,
  age: number | null,
  now: number,
): UsageWindowView {
  if (!w || w.utilization === null || age === null || age > USAGE_FRESH_MINUTES) {
    return { percent: null, resetsAt: w?.resetsAt ?? null, state: "bilinmiyor" };
  }
  if (w.resetsAt && Date.parse(w.resetsAt) <= now) {
    return { percent: null, resetsAt: null, state: "sifirlandi" };
  }
  return {
    percent: Math.round(Math.min(Math.max(w.utilization, 0), 100)),
    resetsAt: w.resetsAt,
    state: age <= USAGE_LIVE_MINUTES ? "kesin" : "son_bilinen",
  };
}

export function usageView(snapshot: UsageSnapshot | null, now = Date.now()): UsageView {
  const age = snapshot
    ? Math.max(0, Math.round((now - Date.parse(snapshot.fetchedAt)) / 60000))
    : null;
  return {
    session: windowView(snapshot?.session, age, now),
    week: windowView(snapshot?.week, age, now),
    ageMinutes: age,
  };
}

/** Pencerelerin en yükseği (0–100); veri yoksa null. Paralellik kısma kancası için. */
export function usagePeak(view: UsageView): number | null {
  const values = [view.session.percent, view.week.percent].filter((v): v is number => v !== null);
  return values.length ? Math.max(...values) : null;
}

export function parseUsageSnapshot(raw: string | null | undefined): UsageSnapshot | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as UsageSnapshot;
    return typeof v.fetchedAt === "string" ? v : null;
  } catch {
    return null;
  }
}
