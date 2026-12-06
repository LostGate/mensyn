// Abonelikler ve maliyet (PLAN Aşama 4): dönem, yenileme tarihi ve aylık karşılık hesapları.
import { z } from "zod";

export const SUBSCRIPTION_PERIODS = ["aylik", "yillik"] as const;
export type SubscriptionPeriod = (typeof SUBSCRIPTION_PERIODS)[number];

/** Yenilemeden kaç gün önce hatırlatılır. */
export const RENEWAL_REMIND_DAYS = 3;

export const subscriptionInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  fee: z.number().min(0).max(1_000_000),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/),
  period: z.enum(SUBSCRIPTION_PERIODS).default("aylik"),
  renewalDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
  notes: z.string().max(300).default(""),
});
export type SubscriptionInput = z.infer<typeof subscriptionInputSchema>;

function parseDay(d: string): Date {
  return new Date(`${d}T00:00:00Z`);
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Bir dönem sonrası (ay sonu taşmasında ayın son günü: 31 Oca → 28/29 Şub). */
export function addPeriod(day: string, period: SubscriptionPeriod): string {
  const d = parseDay(day);
  const y = d.getUTCFullYear() + (period === "yillik" ? 1 : 0);
  const m = d.getUTCMonth() + (period === "aylik" ? 1 : 0);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return fmt(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last))));
}

/** Geçmişte kalan yenileme tarihini bugüne ya da sonrasına taşır. */
export function nextRenewal(day: string, period: SubscriptionPeriod, today: string): string {
  let d = day;
  for (let i = 0; i < 1000 && d < today; i++) d = addPeriod(d, period);
  return d;
}

/** İki gün arası tam gün farkı (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000);
}

export function monthlyEquivalent(fee: number, period: SubscriptionPeriod): number {
  return period === "yillik" ? fee / 12 : fee;
}

/** Para birimine göre aylık toplamlar (çevrim yapılmaz; kur uydurulmaz). */
export function monthlyTotals(
  rows: { fee: number; currency: string; period: SubscriptionPeriod; active: boolean }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (!r.active) continue;
    out[r.currency] =
      Math.round(((out[r.currency] ?? 0) + monthlyEquivalent(r.fee, r.period)) * 100) / 100;
  }
  return out;
}
