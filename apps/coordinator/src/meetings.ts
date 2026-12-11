// Yazılı toplantılar (PLAN Aşama 3): günlük durum (her sabah), haftalık özet (pazartesi), anlık
// (Direktör sohbetten isteyince). Veri veritabanından deterministik toplanır; koordinatör modeli
// kısa bir rapora çevirir. Rapor sohbete kart olarak düşer; acil olmayan bekleyen sorular kartın
// altında toplu sorulur (PLAN "karar kuyruğu toplantıda toplu sorulur").
import { and, desc, eq, gte, inArray, notInArray } from "drizzle-orm";
import { z } from "zod";
import {
  approvals,
  chatMessages,
  meetings,
  projects,
  questions,
  tasks,
  type Db,
  readSetting,
  writeSetting,
} from "@workspace/db";
import { loadPrompt, renderPrompt } from "@workspace/prompts";
import {
  hourMinute,
  modelFor,
  parseUsageSnapshot,
  usageView,
  type ChatAction,
  MEETING_LAST_DAY_KEY,
  USAGE_SNAPSHOT_KEY,
  BACKUP_STATE_KEY,
  type Agenda,
} from "@workspace/shared";
import { runStructured } from "./claude/client";
import { upcomingRenewals } from "./subscriptions";
import { readPreferences } from "./prefs";
import { localParts } from "./time";

export { localParts };
import type { Context } from "./pipeline/context";
import { pickText, uiLanguage } from "./ui-language";

export type MeetingKind = "gunluk" | "haftalik" | "anlik";
export const MEETING_HOUR = 9;
const LAST_KEY = MEETING_LAST_DAY_KEY;

export const MEETING_LABELS: Record<MeetingKind, { en: string; tr: string }> = {
  gunluk: { en: "Daily status", tr: "Günlük durum" },
  haftalik: { en: "Weekly summary", tr: "Haftalık özet" },
  anlik: { en: "Instant meeting", tr: "Anlık toplantı" },
};

/** Bugünün planlı toplantısı: saat 09:00'dan sonra ve bugün yapılmadıysa; pazartesi haftalık. */
export function dueMeeting(db: Db, now = new Date()): MeetingKind | null {
  const { date, hour, minute, weekday } = localParts(now);
  const p = readPreferences(db);
  const [h, m] = hourMinute(p.meetingTime);
  if (hour * 60 + minute < h * 60 + m || readSetting(db, LAST_KEY) === date) return null;
  if (p.weeklyDay && weekday === p.weeklyDay) return "haftalik";
  return p.dailyMeeting ? "gunluk" : null;
}

export function collectAgenda(db: Db, since: Date, now = new Date()): Agenda {
  const projectName = new Map(
    db
      .select()
      .from(projects)
      .all()
      .map((p) => [p.id, p.name]),
  );
  const title = (t: { title: string; requestText: string }) =>
    (t.title || t.requestText).replace(/\s+/g, " ").slice(0, 100);
  const sinceIso = since.toISOString();

  const finished = db
    .select()
    .from(tasks)
    .where(and(inArray(tasks.status, ["kapandi", "iptal"]), gte(tasks.updatedAt, sinceIso)))
    .orderBy(desc(tasks.updatedAt))
    .all()
    .map((t) => ({
      title: title(t),
      project: projectName.get(t.projectId) ?? "",
      status: t.status === "kapandi" ? "completed" : "cancelled",
    }));
  const open = db
    .select()
    .from(tasks)
    .where(notInArray(tasks.status, ["kapandi", "iptal"]))
    .all();
  const running = open
    .filter((t) => t.status !== "engellendi")
    .map((t) => ({
      title: title(t),
      project: projectName.get(t.projectId) ?? "",
      status: t.status,
      progress: t.plan?.length
        ? `${t.progress?.completedSteps.length ?? 0}/${t.plan.length} steps`
        : null,
    }));
  const blocked = open
    .filter((t) => t.status === "engellendi")
    .map((t) => ({
      title: title(t),
      project: projectName.get(t.projectId) ?? "",
      reason: t.error?.slice(0, 200) ?? null,
    }));
  const taskTitle = new Map(open.map((t) => [t.id, title(t)]));
  const approvalsPending = db
    .select()
    .from(approvals)
    .where(eq(approvals.status, "bekliyor"))
    .all()
    .map((a) => ({
      title: taskTitle.get(a.taskId) ?? "",
      kind: a.kind,
      waitingHours: Math.round((now.getTime() - Date.parse(a.createdAt)) / 3_600_000),
    }));
  const openQuestions = db
    .select()
    .from(questions)
    .where(eq(questions.status, "bekliyor"))
    .all()
    .map((q) => ({
      id: q.id,
      question: q.question,
      task: taskTitle.get(q.taskId) ?? "",
      urgent: q.urgent,
    }));
  const view = usageView(parseUsageSnapshot(readSetting(db, USAGE_SNAPSHOT_KEY)), now.getTime());
  let backup: Agenda["backup"] = null;
  try {
    const b = JSON.parse(readSetting(db, BACKUP_STATE_KEY) ?? "null") as {
      at: string;
      errors: string[];
    } | null;
    if (b) backup = { at: b.at, errors: b.errors.length };
  } catch {
    backup = null;
  }
  return {
    period: { start: sinceIso, end: now.toISOString() },
    finished,
    running,
    blocked,
    pendingApprovals: approvalsPending,
    questions: openQuestions,
    usage:
      view.session.percent !== null || view.week.percent !== null
        ? { session: view.session.percent, week: view.week.percent }
        : null,
    backup,
    renewals: upcomingRenewals(db, now, 7),
  };
}

/** Konuşacak bir şey var mı? (planlı toplantı boşsa yapılmaz) */
export function hasContent(a: Agenda): boolean {
  return (
    a.finished.length +
      a.running.length +
      a.blocked.length +
      a.pendingApprovals.length +
      a.questions.length >
    0
  );
}

const reportSchema = z.object({ rapor: z.string().min(1).max(3000) });

export type ReportWriter = (ctx: Context, kind: MeetingKind, agenda: Agenda) => Promise<string>;

export const writeReport: ReportWriter = async (ctx, kind, agenda) => {
  const result = await runStructured({
    systemPrompt: loadPrompt("coordinator"),
    prompt: renderPrompt(loadPrompt("meeting"), {
      tur: MEETING_LABELS[kind].en,
      veri: JSON.stringify(agenda, null, 1),
    }),
    schema: reportSchema,
    cwd: ctx.env.WORKSPACE_ROOT,
    model: modelFor("coordinator", ctx.env),
    maxTurns: 2,
  });
  return result.output.rapor;
};

/** Toplantıyı yapar: kayıt + sohbete kart (bekleyen soruların kartları dahil). */
export async function holdMeeting(
  ctx: Context,
  kind: MeetingKind,
  now = new Date(),
  writer: ReportWriter = writeReport,
  /** false: kart sohbete ayrı bildirim olarak yazılmaz (anlık toplantıda yanıtın içinde gösterilir). */
  post = true,
): Promise<{ id: string; rapor: string; actions: ChatAction[] } | null> {
  const { db } = ctx;
  const days = kind === "haftalik" ? 7 : 1;
  const last = db.select().from(meetings).orderBy(desc(meetings.at)).get();
  const since =
    kind === "anlik" && last ? new Date(last.at) : new Date(now.getTime() - days * 86_400_000);
  const agenda = collectAgenda(db, since, now);
  const markDone = () => {
    if (kind !== "anlik") writeSetting(db, LAST_KEY, localParts(now).date);
  };
  if (kind !== "anlik" && !hasContent(agenda)) {
    markDone();
    return null;
  }

  // Rapor yazılamazsa (kota, ağ) işaret konmaz: bir sonraki denemede yeniden yapılır.
  const report = await writer(ctx, kind, agenda);
  markDone();
  const id = crypto.randomUUID();
  db.insert(meetings)
    .values({
      id,
      kind,
      at: now.toISOString(),
      agenda: [{ report, data: agenda }],
      decisions: [],
    })
    .run();
  const actions: ChatAction[] = [
    { kind: "toplanti", meetingId: id },
    ...agenda.questions.map((q) => ({ kind: "soru" as const, questionId: q.id })),
  ];
  if (post) {
    db.insert(chatMessages)
      .values({
        role: "bildirim",
        status: "tamam",
        // Koordinatör bir sonraki turda raporu <bildirimler> içinde görür.
        content: `${pickText(uiLanguage(db), MEETING_LABELS[kind])}:\n${report}`,
        actions,
      })
      .run();
  }
  return { id, rapor: report, actions };
}

/** Planlı toplantı zamanı geldiyse yapar. Asla fırlatmaz. */
export async function meetingIfDue(ctx: Context, now = new Date()): Promise<MeetingKind | null> {
  const kind = dueMeeting(ctx.db, now);
  if (!kind) return null;
  try {
    await holdMeeting(ctx, kind, now);
  } catch (error) {
    ctx.log.error({ err: error }, "meeting could not be held");
  }
  return kind;
}
