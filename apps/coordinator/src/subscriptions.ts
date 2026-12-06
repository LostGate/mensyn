// Abonelik yenilemeleri: geçen yenileme tarihi dönem kadar ileri alınır; yaklaşan yenileme için
// (3 gün kala) sohbete tek hatırlatma düşer (anlık bildirimle telefona da gider).
import { eq } from "drizzle-orm";
import { chatMessages, subscriptions, type Db, readSetting, writeSetting } from "@workspace/db";
import {
  RENEWAL_REMIND_DAYS,
  daysBetween,
  nextRenewal,
  type SubscriptionPeriod,
  SUBSCRIPTION_REMINDER_KEY_PREFIX,
} from "@workspace/shared";
import { localParts } from "./time";
import { pickText, uiLanguage, type UiLanguage } from "./ui-language";

const REMIND_KEY = SUBSCRIPTION_REMINDER_KEY_PREFIX;

export function formatDay(day: string, lang: UiLanguage = "tr"): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-US", {
    day: "numeric",
    month: "short",
  });
}

export function formatFee(fee: number, currency: string, lang: UiLanguage = "tr"): string {
  return `${fee.toLocaleString(lang === "tr" ? "tr-TR" : "en-US", { maximumFractionDigits: 2 })} ${currency}`;
}

/** Yenileme tarihlerini günceller, yaklaşanlar için hatırlatır; yazılan hatırlatma sayısı. */
export function renewalReminders(db: Db, now = new Date()): number {
  const today = localParts(now).date;
  const lang = uiLanguage(db);
  let posted = 0;
  for (const s of db.select().from(subscriptions).where(eq(subscriptions.active, true)).all()) {
    if (!s.renewalDate) continue;
    const next = nextRenewal(s.renewalDate, s.period as SubscriptionPeriod, today);
    if (next !== s.renewalDate) {
      db.update(subscriptions).set({ renewalDate: next }).where(eq(subscriptions.id, s.id)).run();
    }
    const left = daysBetween(today, next);
    if (left > RENEWAL_REMIND_DAYS) continue;
    const key = REMIND_KEY + s.id;
    if (readSetting(db, key) === next) continue;
    const when =
      left === 0
        ? pickText(lang, { en: "today", tr: "bugün" })
        : pickText(lang, { en: `in ${left} days`, tr: `${left} gün sonra` });
    db.insert(chatMessages)
      .values({
        role: "bildirim",
        status: "tamam",
        content: pickText(lang, {
          en: `Subscription renewing: ${s.name} · ${formatDay(next, lang)} (${when}) · ${formatFee(s.monthlyFee, s.currency, lang)}`,
          tr: `Abonelik yenileniyor: ${s.name} · ${formatDay(next, lang)} (${when}) · ${formatFee(s.monthlyFee, s.currency, lang)}`,
        }),
        actions: [],
      })
      .run();
    writeSetting(db, key, next);
    posted++;
  }
  return posted;
}

/** Önümüzdeki `days` gün içindeki yenilemeler (toplantı gündemi için). */
export function upcomingRenewals(
  db: Db,
  now = new Date(),
  days = 7,
): { name: string; date: string; amount: string }[] {
  const today = localParts(now).date;
  return db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.active, true))
    .all()
    .filter((s) => s.renewalDate)
    .map((s) => ({ s, next: nextRenewal(s.renewalDate!, s.period as SubscriptionPeriod, today) }))
    .filter(({ next }) => daysBetween(today, next) <= days)
    .sort((a, b) => a.next.localeCompare(b.next))
    .map(({ s, next }) => ({
      name: s.name,
      date: formatDay(next),
      amount: formatFee(s.monthlyFee, s.currency),
    }));
}
