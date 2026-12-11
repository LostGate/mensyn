// Plan kullanımı (5 saatlik / haftalık yüzde), kurulu `claude` ile. Birincil yol `get_usage` denetim
// isteği (model çağrısı yok; belgelenmemiş). O yol çalışmazsa belgeli yedek: CLI süreçlerinin her
// yanıtta bildirdiği `rate_limit_event` değerlerinden son görülen.
import type { UsageSnapshot, UsageWindow } from "@workspace/shared";
import type { CliRateLimitEvent } from "./cli-messages";
import {
  openClaude,
  setRateLimitObserver,
  type CliOptions,
  type ClaudeProcess,
} from "./cli-process";

const FETCH_TIMEOUT_MS = 45_000;
/** Yedek veri bu kadar eskiyse kullanılmaz. */
export const FALLBACK_MAX_AGE_MS = 15 * 60_000;

type RawWindow = { utilization?: number | null; resets_at?: string | null } | null | undefined;

interface RawUsage {
  subscription_type?: string | null;
  rate_limits_available?: boolean;
  rate_limits?: { five_hour?: RawWindow; seven_day?: RawWindow };
}

const toWindow = (w: RawWindow): UsageWindow | null =>
  w ? { utilization: w.utilization ?? null, resetsAt: w.resets_at ?? null } : null;

/** `get_usage` yanıtını anlık görüntüye çevirir; veri yoksa null. */
export function usageFromControl(raw: unknown, now = new Date()): UsageSnapshot | null {
  const r = raw as RawUsage | null;
  if (!r || !r.rate_limits_available || !r.rate_limits) return null;
  return {
    fetchedAt: now.toISOString(),
    subscription: r.subscription_type ?? null,
    session: toWindow(r.rate_limits.five_hour),
    week: toWindow(r.rate_limits.seven_day),
  };
}

interface Seen {
  window: UsageWindow;
  at: number;
}
const seen: { session?: Seen; week?: Seen } = {};

const WINDOW_KEYS = { five_hour: "session", seven_day: "week" } as const;

const percent = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) / 10 : null;
const iso = (v: unknown): string | null =>
  typeof v === "number" ? new Date(v * 1000).toISOString() : typeof v === "string" ? v : null;

/** Bir `rate_limit_event`ten pencere yüzdelerini saklar (oran 0–1 gelir; yüzdeye çevrilir). */
export function noteRateLimit(info: CliRateLimitEvent["rate_limit_info"], now = Date.now()): void {
  const windows = info.unifiedWindows as
    Record<string, { utilization?: unknown; resetsAt?: unknown; resets_at?: unknown }> | undefined;
  let any = false;
  for (const [raw, key] of Object.entries(WINDOW_KEYS)) {
    const w = windows?.[raw];
    const utilization = percent(w?.utilization);
    if (utilization === null) continue;
    seen[key] = {
      window: { utilization, resetsAt: iso(w?.resetsAt ?? w?.resets_at) },
      at: now,
    };
    any = true;
  }
  if (any) return;
  // Pencere dökümü yoksa belgeli alanlar: tek pencerenin oranı ve sıfırlanma zamanı.
  const utilization = percent(info.utilization);
  if (utilization === null) return;
  const key = info.rateLimitType === "seven_day" ? "week" : "session";
  seen[key] = { window: { utilization, resetsAt: iso(info.resetsAt) }, at: now };
}

/** Son görülen `rate_limit_event` değerlerinden anlık görüntü; taze veri yoksa null. */
export function usageFromEvents(now = Date.now()): UsageSnapshot | null {
  const fresh = (s: Seen | undefined) => (s && now - s.at <= FALLBACK_MAX_AGE_MS ? s.window : null);
  const session = fresh(seen.session);
  const week = fresh(seen.week);
  if (!session && !week) return null;
  return { fetchedAt: new Date(now).toISOString(), subscription: null, session, week };
}

/** Yalnız testler. */
export function resetSeenRateLimits(): void {
  delete seen.session;
  delete seen.week;
}

setRateLimitObserver((info) => noteRateLimit(info));

/** Kurulu `claude` sürecini açan işlev (testte sahtesi verilir). */
export type CliOpener = (options: CliOptions) => Pick<ClaudeProcess, "control" | "close">;

/** Planın kullanım pencereleri; hiçbir yoldan veri yoksa null. */
export async function fetchPlanUsageCli(
  cwd: string,
  env: Record<string, string | undefined>,
  open: CliOpener = openClaude,
): Promise<UsageSnapshot | null> {
  let proc: ReturnType<CliOpener> | null = null;
  try {
    proc = open({
      cwd,
      env,
      tools: [],
      settingSources: [],
      settings: { disableClaudeAiConnectors: true },
    });
    const raw = await proc.control(
      { subtype: "get_usage", skip_behaviors: true },
      FETCH_TIMEOUT_MS,
    );
    return usageFromControl(raw) ?? usageFromEvents();
  } catch {
    // Denetim isteği bu sürümde yoksa ya da süreç açılamadıysa belgeli yedeğe düş.
    return usageFromEvents();
  } finally {
    proc?.close();
  }
}
