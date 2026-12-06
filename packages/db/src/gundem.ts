// Gündem'in kalıcı kısmı (`settings`): konu defteri, odak düzeltmeleri ve koordinatörün yazdığı sinyal
// özeti. Saf mantık `@workspace/shared/gundem`'de; burada yalnız okuma/yazma ve veritabanı sinyalleri var.
import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import {
  AGENDA_TOPIC_KEY,
  AGENDA_FOCUS_CORRECTION_KEY,
  AGENDA_FOCUS_SIGNAL_KEY,
  AGENDA_SUMMARY_TRACE_KEY,
  FOCUS_WINDOW_HOUR,
  ledgerExtract,
  ledgerResolve,
  ledgerAdd,
  correctionResolve,
  isTopicHidden,
  textIdentity,
  focusSentence,
  focusFix,
  focusCompute,
  focusFreeRelease,
  summaryTraceResolve,
  signalSummaryResolve,
  type LogSuggestion,
  type LogSummary,
  type TopicRecord,
  type TopicType,
  type Focus,
  type FocusCorrection,
  type FocusSignalSummary,
  type FocusSignal,
  type SummaryTrace,
} from "@workspace/shared";
import type { Db } from "./client";
import { approvalCards, queueItems, chatItems } from "./schema";
import { DECISION_PENDING_APPROVAL } from "./toplanti";
import { readSetting, writeSetting } from "./settings";

// ---------------------------------------------------------------- konu defteri

/** Kapalı ve süresi dolmamış ertelenmiş konular, en yeni başta. */
export function topicLedger(db: Db, now = new Date()): TopicRecord[] {
  return ledgerResolve(readSetting(db, AGENDA_TOPIC_KEY), now);
}

export interface TopicInput {
  kind: TopicType;
  text: string;
  source: string;
  /** Kesin kimlik (ör. "onay:12"); yoksa metinden türetilir. */
  identity?: string | undefined;
}

function record(g: TopicInput, now: Date, end?: Date): TopicRecord {
  return {
    identity: g.identity ?? textIdentity(g.kind, g.text),
    kind: g.kind,
    status: end ? "ertelendi" : "kapandi",
    text: g.text.slice(0, 300),
    source: g.source.slice(0, 80),
    time: now.toISOString(),
    ...(end ? { end: end.toISOString() } : {}),
  };
}

/** "Bitti, bir daha gösterme": konu kapanır ve hiçbir listede yeniden çıkmaz (geri alınana dek). */
export function topicClose(db: Db, g: TopicInput, now = new Date()): TopicRecord {
  const k = record(g, now);
  writeSetting(db, AGENDA_TOPIC_KEY, JSON.stringify(ledgerAdd(topicLedger(db, now), k)));
  return k;
}

/** Ertele: konu `saat` saat sonra kendiliğinden geri gelir. */
export function topicPostpone(db: Db, g: TopicInput, hour: number, now = new Date()): TopicRecord {
  const k = record(g, now, new Date(now.getTime() + hour * 3600_000));
  writeSetting(db, AGENDA_TOPIC_KEY, JSON.stringify(ledgerAdd(topicLedger(db, now), k)));
  return k;
}

/** Geri al: kayıt defterden çıkar, konu yeniden görünür; kayıt yoksa false. */
export function topicBackGet(db: Db, identity: string, now = new Date()): boolean {
  const ledger = topicLedger(db, now);
  if (!ledger.some((k) => k.identity === identity)) return false;
  writeSetting(db, AGENDA_TOPIC_KEY, JSON.stringify(ledgerExtract(ledger, identity)));
  return true;
}

/** Önerinin defterdeki metni: aynı başlık başka projede ayrı konudur. */
export function suggestionTopicText(o: Pick<LogSuggestion, "projectName" | "title">): string {
  return `${o.projectName}: ${o.title}`;
}

/**
 * Kartın gösterilecek hâli: defterde kapalı/ertelenmiş bekleyenler ve öneriler, ayrıca karara bağlanmış
 * onay kartları çıkar. Başlatılmış öneri kartta kalır (kuyruk numarasıyla).
 */
export function summaryFilter(db: Db, summary: LogSummary, now = new Date()): LogSummary {
  const ledger = topicLedger(db, now);
  const openApproval = new Set(
    db
      .select({ no: approvalCards.no })
      .from(approvalCards)
      .where(inArray(approvalCards.status, [...DECISION_PENDING_APPROVAL]))
      .all()
      .map((k) => `onay:${k.no}`),
  );
  return {
    ...summary,
    pending: summary.pending.filter((b) =>
      b.identity?.startsWith("onay:")
        ? openApproval.has(b.identity) &&
          !isTopicHidden(ledger, { kind: "onay", text: b.text, identity: b.identity })
        : !isTopicHidden(ledger, { kind: "not", text: b.text, identity: b.identity }),
    ),
    suggestions: summary.suggestions.filter(
      (o) =>
        o.status === "baslatildi" ||
        !isTopicHidden(ledger, { kind: "oneri", text: suggestionTopicText(o) }),
    ),
  };
}

// ---------------------------------------------------------------- odak

export function focusSignalSummary(db: Db): FocusSignalSummary | null {
  return signalSummaryResolve(readSetting(db, AGENDA_FOCUS_SIGNAL_KEY));
}

/** Koordinatör yazar; içerik değişmediyse yazmaz (true = yazıldı). */
export function focusSignalSummaryWrite(db: Db, o: FocusSignalSummary): boolean {
  const previous = focusSignalSummary(db);
  if (
    previous &&
    JSON.stringify([previous.candidates, previous.projects]) ===
      JSON.stringify([o.candidates, o.projects])
  )
    return false;
  writeSetting(db, AGENDA_FOCUS_SIGNAL_KEY, JSON.stringify(o));
  return true;
}

export function focusCorrection(db: Db): FocusCorrection {
  return correctionResolve(readSetting(db, AGENDA_FOCUS_CORRECTION_KEY));
}

/** Şu anki odak: sinyal özeti + kullanıcının düzeltmeleri. */
export function agendaFocus(db: Db, now = new Date()): Focus {
  const summary = focusSignalSummary(db);
  const names = new Map((summary?.projects ?? []).map((p) => [p.project, p.name]));
  return focusCompute(summary, focusCorrection(db), names, now);
}

/** Sesli mod ve arayüz için tek kısa cümle. */
export function agendaFocusSentence(db: Db, now = new Date()): string {
  return focusSentence(agendaFocus(db, now));
}

/** Kullanıcı odağı düzeltti (proje null = "belirli bir odak yok"); bilinmeyen proje reddedilir (null). */
export function agendaFocusFix(db: Db, project: string | null, now = new Date()): Focus | null {
  const summary = focusSignalSummary(db);
  if (project !== null && !summary?.projects.some((p) => p.project === project)) return null;
  const shown = agendaFocus(db, now).project;
  writeSetting(
    db,
    AGENDA_FOCUS_CORRECTION_KEY,
    JSON.stringify(focusFix(focusCorrection(db), project, shown, now)),
  );
  return agendaFocus(db, now);
}

/** Sabitlemeyi kaldırır: odak yeniden kendiliğinden çıkarılır (öğrenilenler kalır). */
export function agendaFocusFree(db: Db, now = new Date()): Focus {
  writeSetting(
    db,
    AGENDA_FOCUS_CORRECTION_KEY,
    JSON.stringify(focusFreeRelease(focusCorrection(db))),
  );
  return agendaFocus(db, now);
}

/**
 * Veritabanındaki odak sinyalleri: kullanıcının proje sohbetlerine yazdıkları, onay kartları (açılış ve
 * karar) ve kuyruk işleri. İş defteri ve commit sinyallerini koordinatör ekler.
 */
export function focusDbSignals(db: Db, now = new Date()): FocusSignal[] {
  const since = new Date(now.getTime() - FOCUS_WINDOW_HOUR * 3600_000).toISOString();
  const s: FocusSignal[] = [];
  for (const r of db
    .select({ project: chatItems.project, time: chatItems.at })
    .from(chatItems)
    .where(
      and(eq(chatItems.kind, "kullanici"), isNotNull(chatItems.project), gte(chatItems.at, since)),
    )
    .all())
    if (r.project) s.push({ project: r.project, kind: "sohbet", time: r.time });
  for (const k of db.select().from(approvalCards).all()) {
    if (!k.project) continue;
    if (k.createdAt >= since)
      s.push({ project: k.project, kind: "onay", time: k.createdAt, title: k.title });
    if (k.decidedAt && k.decidedAt >= since)
      s.push({ project: k.project, kind: "onay", time: k.decidedAt, title: k.title });
  }
  for (const q of db.select().from(queueItems).where(gte(queueItems.createdAt, since)).all())
    if (q.projectId)
      s.push({ project: q.projectId, kind: "kuyruk", time: q.createdAt, title: q.text });
  return s;
}

// ---------------------------------------------------------------- özet izi

export function summaryTrace(db: Db): SummaryTrace | null {
  return summaryTraceResolve(readSetting(db, AGENDA_SUMMARY_TRACE_KEY));
}

export function summaryTraceWrite(db: Db, trace: SummaryTrace): void {
  writeSetting(db, AGENDA_SUMMARY_TRACE_KEY, JSON.stringify(trace));
}
