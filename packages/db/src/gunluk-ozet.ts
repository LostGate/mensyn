// Günlük özet kartı: öneri bütçesi (haftalık kotanın %20'si) ve "Başlat" (öneriyi kuyruğa ekler).
// Kartlar sohbetten ayrı, `settings`'te tutulur (Toplantı > Günlük özet sekmesi okur). Web'in "Başlat"
// isteği (/api/gunluk-ozet) ve koordinatörün zamanlayıcısı buradan çağırır.
import { inArray } from "drizzle-orm";
import {
  LOG_SUMMARY_BUDGET_KEY,
  LOG_SUMMARY_RECORD_KEY,
  LOG_SUMMARY_RECORD_LIMIT,
  USAGE_SNAPSHOT_KEY,
  budgetResolve,
  budgetAdvance,
  budgetSummary,
  startStatus,
  parseUsageSnapshot,
  usageView,
  type BudgetStatus,
  type LogSummary,
  type LogSummaryRecord,
  type SuggestionBudget,
  withNewKeys,
  LOG_SUMMARY_RECORD_LEGACY_KEYS,
} from "@workspace/shared";
import type { Db } from "./client";
import { topicClose, suggestionTopicText } from "./gundem";
import { addQueueItem } from "./queue";
import { queueItems } from "./schema";
import { readSetting, writeSetting } from "./settings";

export type LogSummaryItem = LogSummaryRecord;

export function budgetRead(db: Db): BudgetStatus {
  return budgetResolve(readSetting(db, LOG_SUMMARY_BUDGET_KEY));
}

/** Haftalık kullanım: yüzde (taze değilse null) ve pencerenin sıfırlanma zamanı. */
function weekly(db: Db, now: Date): { yuzde: number | null; hafta: string | null } {
  const snap = parseUsageSnapshot(readSetting(db, USAGE_SNAPSHOT_KEY));
  const w = usageView(snap, now.getTime()).week;
  return { yuzde: w.percent, hafta: w.resetsAt ?? snap?.week?.resetsAt ?? null };
}

/** Bütçe izini kuyruk durumları ve güncel haftalık kullanımla ilerletir; özetini döner. */
export function budgetRefresh(db: Db, now = new Date()): SuggestionBudget {
  const d = budgetRead(db);
  const { yuzde: percent, hafta: week } = weekly(db, now);
  const ids = d.jobs.map((i) => i.queueId);
  const states = new Map(
    ids.length
      ? db
          .select({ id: queueItems.id, status: queueItems.status })
          .from(queueItems)
          .where(inArray(queueItems.id, ids))
          .all()
          .map((r) => [r.id, r.status] as const)
      : [],
  );
  // Silinmiş kuyruk kaydı iptal sayılır.
  for (const id of ids) if (!states.has(id)) states.set(id, "iptal");
  const newValue = budgetAdvance(d, week, percent, states);
  const json = JSON.stringify(newValue);
  if (json !== JSON.stringify(d)) writeSetting(db, LOG_SUMMARY_BUDGET_KEY, json);
  return budgetSummary(newValue, percent !== null);
}

/** Kayıtlı kartlar, en yeni başta (bozuk kayıt boş sayılır). */
export function logSummaries(db: Db): LogSummaryItem[] {
  const raw = readSetting(db, LOG_SUMMARY_RECORD_KEY);
  if (!raw) return [];
  try {
    const v: unknown = withNewKeys(JSON.parse(raw), LOG_SUMMARY_RECORD_LEGACY_KEYS);
    return Array.isArray(v)
      ? (v as LogSummaryItem[]).filter((o) => o && o.kind === "gunluk_ozet" && o.summary)
      : [];
  } catch {
    return [];
  }
}

export function logSummaryFind(db: Db, id: string): LogSummaryItem | null {
  return logSummaries(db).find((o) => o.id === id) ?? null;
}

/** En son günlük özet kartı. */
export function lastLogSummary(db: Db): LogSummaryItem | null {
  return logSummaries(db)[0] ?? null;
}

/** Kartı yazar: aynı kimlik yerinde güncellenir, yenisi başa eklenir; eskiler sınırda kırpılır. */
export function logSummarySave(db: Db, item: LogSummaryItem): void {
  const list = logSummaries(db);
  const i = list.findIndex((o) => o.id === item.id);
  if (i >= 0) list[i] = item;
  else list.unshift(item);
  list.sort((x, y) => (x.time < y.time ? 1 : x.time > y.time ? -1 : 0));
  writeSetting(db, LOG_SUMMARY_RECORD_KEY, JSON.stringify(list.slice(0, LOG_SUMMARY_RECORD_LIMIT)));
}

/** Kartın bütçe bilgisi değiştiyse yeni hâli (yayın için); değişmediyse null. */
export function cardBudgetRefresh(
  db: Db,
  item: LogSummaryItem,
  budget: SuggestionBudget,
): LogSummaryItem | null {
  if (JSON.stringify(item.summary.budget) === JSON.stringify(budget)) return null;
  const newValue: LogSummaryItem = { ...item, summary: { ...item.summary, budget: budget } };
  logSummarySave(db, newValue);
  return newValue;
}

export type SuggestionStartResult =
  | { ok: true; oge: LogSummaryItem; kuyrukNo: number }
  | { ok: false; hata: string; oge?: LogSummaryItem };

/**
 * "Başlat": öneriyi kuyruğa ekler (`kuyruk ekle` ile aynı kayıt), bütçe izine yazar, kartı günceller.
 * Bütçe doluysa, kart eskiyse ya da öneri zaten başladıysa eklemez.
 */
export function suggestionStart(
  db: Db,
  itemId: string,
  suggestionId: string,
  now = new Date(),
): SuggestionStartResult {
  const found = logSummaryFind(db, itemId);
  if (!found) return { ok: false, hata: "Kart bulunamadı" };
  const budget = budgetRefresh(db, now);
  const item: LogSummaryItem = { ...found, summary: { ...found.summary, budget: budget } };
  const suggestion = item.summary.suggestions.find((o) => o.id === suggestionId);
  if (!suggestion) return { ok: false, hata: "Öneri bulunamadı", oge: item };
  const d = startStatus(item.summary, suggestion);
  if (!d.aktif) {
    logSummarySave(db, item);
    return { ok: false, hata: d.neden ?? "Başlatılamaz", oge: item };
  }
  return db.transaction((tx) => {
    const queueItem = addQueueItem(tx as unknown as Db, {
      text: suggestion.task,
      projectId: suggestion.project,
    });
    const b = budgetRead(tx as unknown as Db);
    b.jobs.push({ queueId: queueItem.id, start: null, end: null, closed: false });
    writeSetting(tx as unknown as Db, LOG_SUMMARY_BUDGET_KEY, JSON.stringify(b));
    const summary: LogSummary = {
      ...item.summary,
      suggestions: item.summary.suggestions.map((o) =>
        o.id === suggestionId ? { ...o, status: "baslatildi" as const, queueNo: queueItem.no } : o,
      ),
    };
    const newValue: LogSummaryItem = { ...item, summary: summary };
    logSummarySave(tx as unknown as Db, newValue);
    // Başlatılan iş konu defterine girer: bittikten sonra yeniden önerilmez.
    topicClose(
      tx as unknown as Db,
      {
        kind: "oneri",
        text: suggestionTopicText(suggestion),
        source: `${suggestion.projectName} · başlatıldı`,
      },
      now,
    );
    return { ok: true as const, oge: newValue, kuyrukNo: queueItem.no };
  });
}
