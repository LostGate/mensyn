// Kota durumunun log satırı: kurulu `claude` süreçleri her yanıtta `rate_limit_event` bildirir.
// Her olayı yazmak logu doldurur; yalnız durum değişimi (pencere başına) ve retler yazılır.
import type { CliRateLimitEvent } from "./cli-messages";

type Info = CliRateLimitEvent["rate_limit_info"];
type Log = (fields: object, message: string) => void;

/** Aynı pencerenin art arda retleri en çok bu aralıkla yazılır (her açık oturum ayrı bildirir). */
export const REJECTED_LOG_GAP_MS = 60_000;

export const RATE_LIMIT_LOG = "claude rate_limit";

export function rateLimitLogger(
  log: { info: Log; warn: Log },
  now: () => number = Date.now,
): (info: Info) => void {
  const last = new Map<string, { status: string; at: number }>();
  return (info) => {
    const type = info.rateLimitType ?? "unknown";
    const t = now();
    const previous = last.get(type);
    const rejected = info.status === "rejected";
    if (previous?.status === info.status && !(rejected && t - previous.at >= REJECTED_LOG_GAP_MS))
      return;
    last.set(type, { status: info.status, at: t });
    const fields = {
      status: info.status,
      type,
      ...(typeof info.utilization === "number"
        ? { percent: Math.round(info.utilization * 1000) / 10 }
        : {}),
      ...(typeof info.resetsAt === "number"
        ? { resetsAt: new Date(info.resetsAt * 1000).toISOString() }
        : {}),
      ...(previous ? { previous: previous.status } : {}),
    };
    if (rejected) log.warn(fields, RATE_LIMIT_LOG);
    else log.info(fields, RATE_LIMIT_LOG);
  };
}
