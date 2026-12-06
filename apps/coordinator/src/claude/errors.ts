// Claude çağrılarının ortak hata türleri ve kota algılama (SDK ve CLI arka uçları birlikte kullanır).
export class QuotaExceededError extends Error {
  constructor(
    message: string,
    public readonly resetsAt: Date | null,
    public readonly rateLimitType?: string,
  ) {
    super(message);
    this.name = "QuotaExceededError";
  }
}

export class ClaudeCallError extends Error {
  constructor(
    message: string,
    public readonly subtype?: string,
    public readonly terminalReason?: string,
  ) {
    super(message);
    this.name = "ClaudeCallError";
  }
}

export const QUOTA_PATTERN =
  /usage limit|rate limit|limit reached|session limit|hit your .{0,20}limit|out of credits|too many requests|overloaded/i;

/** Hata metni kota/limit hatasına işaret ediyor mu? (SDK bazen sonuç yerine istisna fırlatır.) */
export function isQuotaMessage(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return QUOTA_PATTERN.test(text);
}

/** "resets 3am", "resets at 14:30" gibi ifadelerden yaklaşık sıfırlanma zamanı (bulunamazsa null). */
export function parseResetTime(text: string, now = new Date()): Date | null {
  const m = /resets?(?:\s+at)?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const ampm = m[3]?.toLowerCase();
  if (ampm === "pm" && hour < 12) hour += 12;
  if (ampm === "am" && hour === 12) hour = 0;
  const d = new Date(now);
  d.setHours(hour, minute, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}
