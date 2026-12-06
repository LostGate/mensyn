// Sohbet verisi: mesajlar, kartlar için görev/onay/soru ayrıntısıyla zenginleştirilir.
import { and, desc, gt, inArray, like, lt, ne, sql } from "drizzle-orm";
import {
  approvals,
  chatMessages,
  projects,
  meetings,
  questions,
  taskEvents,
  tasks,
  type ChatMessage,
  readSetting,
} from "@workspace/db";
import { CHAT_PERMISSION_KEY_PREFIX, type ChatPermissionState } from "@workspace/shared";
import type { ChatCard, ChatItem } from "./chat-types";
import { getDb } from "./db";
import { listTaskFiles } from "./files";
import { texts } from "./strings";

export const CHAT_PAGE = 60;

function firstLine(summary: string, kind: string): string {
  const lines = summary.split("\n").filter(Boolean);
  // Sınır onayında eylem adı yeter ("dosya silme"); komutun kendisi onay sayfasında.
  const line =
    kind === "sinir" ? (lines[0] ?? "").replace(/\s*\(.*\)\s*$/, "") : (lines[1] ?? lines[0] ?? "");
  return line.replace(/^•\s*/, "").slice(0, 320);
}

export function enrich(rows: ChatMessage[]): ChatItem[] {
  const db = getDb();
  const taskIds = new Set<string>();
  const approvalIds = new Set<string>();
  const questionIds = new Set<string>();
  const permissionKeys: string[] = [];
  const meetingIds = new Set<string>();
  for (const r of rows) {
    for (const a of r.actions) {
      if (a.kind === "onay") approvalIds.add(a.approvalId);
      else if (a.kind === "soru") questionIds.add(a.questionId);
      else if (a.kind === "izin") permissionKeys.push(CHAT_PERMISSION_KEY_PREFIX + a.id);
      else if (a.kind === "toplanti") meetingIds.add(a.meetingId);
      else if (a.kind !== "iz" && a.kind !== "ek" && a.kind !== "dis") taskIds.add(a.taskId);
    }
  }
  const approvalMap = new Map(
    approvalIds.size
      ? db
          .select()
          .from(approvals)
          .where(inArray(approvals.id, [...approvalIds]))
          .all()
          .map((a) => [a.id, a])
      : [],
  );
  const permissionMap = new Map(
    permissionKeys.length
      ? permissionKeys.flatMap((k) => {
          const v = readSetting(db, k);
          return v === undefined ? [] : [[k.slice(CHAT_PERMISSION_KEY_PREFIX.length), v] as const];
        })
      : [],
  );
  const meetingMap = new Map(
    meetingIds.size
      ? db
          .select()
          .from(meetings)
          .where(inArray(meetings.id, [...meetingIds]))
          .all()
          .map((m) => [m.id, m])
      : [],
  );
  const questionMap = new Map(
    questionIds.size
      ? db
          .select()
          .from(questions)
          .where(inArray(questions.id, [...questionIds]))
          .all()
          .map((q) => [q.id, q])
      : [],
  );
  for (const a of approvalMap.values()) taskIds.add(a.taskId);
  for (const q of questionMap.values()) taskIds.add(q.taskId);
  const taskMap = new Map(
    taskIds.size
      ? db
          .select()
          .from(tasks)
          .where(inArray(tasks.id, [...taskIds]))
          .all()
          .map((t) => [t.id, t])
      : [],
  );
  const reverted = new Set(
    taskIds.size
      ? db
          .select({ taskId: taskEvents.taskId })
          .from(taskEvents)
          .where(
            and(inArray(taskEvents.taskId, [...taskIds]), like(taskEvents.data, "%revertSha%")),
          )
          .all()
          .map((r) => r.taskId)
      : [],
  );
  const projectMap = new Map(
    db
      .select()
      .from(projects)
      .all()
      .map((p) => [p.id, p]),
  );
  const taskRef = (taskId: string) => {
    const t = taskMap.get(taskId);
    if (!t) return null;
    const p = projectMap.get(t.projectId);
    return {
      task: t,
      title: (t.title || t.requestText).replace(/\s+/g, " ").slice(0, 140),
      projectName: p?.name ?? "",
      projectColor: p?.accentColor ?? "blue",
    };
  };

  return rows.map((r) => {
    const cards: ChatCard[] = [];
    const traces: string[] = [];
    for (const a of r.actions) {
      if (a.kind === "ek" || a.kind === "dis") {
        continue;
      } else if (a.kind === "iz") {
        traces.push(a.text);
      } else if (a.kind === "toplanti") {
        const m = meetingMap.get(a.meetingId);
        const first = (m?.agenda[0] ?? {}) as { report?: string };
        if (m && first.report) {
          cards.push({
            tur: "toplanti",
            meetingId: m.id,
            kind: m.kind,
            at: m.at,
            rapor: first.report,
          });
        }
      } else if (a.kind === "izin") {
        const state = (permissionMap.get(a.id) ?? "zaman_asimi") as ChatPermissionState;
        // Yanıt bittiyse bekleyen kart artık geçersizdir.
        const status = state === "bekliyor" && r.status !== "yaziyor" ? "zaman_asimi" : state;
        cards.push({ tur: "izin", id: a.id, eylem: a.action, ayrinti: a.detail, durum: status });
      } else if (a.kind === "onay") {
        const ap = approvalMap.get(a.approvalId);
        const ref = ap && taskRef(ap.taskId);
        if (ap && ref) {
          cards.push({
            tur: "onay",
            approvalId: ap.id,
            kind: ap.kind,
            status: ap.status,
            taskId: ap.taskId,
            title: ref.title,
            line:
              ap.kind === "plan" && ref.task.plan?.length
                ? texts.onay.planSummary(
                    ref.task.plan.length,
                    ref.task.plan.reduce((sum, st) => sum + st.estimatedMinutes, 0),
                  )
                : firstLine(ap.summary, ap.kind),
            files: ap.kind === "teslim" || ap.kind === "kritik" ? listTaskFiles(ap.taskId) : [],
            auto: /^(Otomatik teslim|Auto(matic)? deliver|Auto-delivery)/i.test(
              ap.decisionNote ?? "",
            ),
            taskStatus: ref.task.status,
            reverted: reverted.has(ap.taskId),
            projectName: ref.projectName,
            projectColor: ref.projectColor,
          });
        }
      } else if (a.kind === "soru") {
        const q = questionMap.get(a.questionId);
        const ref = q && taskRef(q.taskId);
        if (q && ref) {
          cards.push({
            tur: "soru",
            questionId: q.id,
            question: q.question,
            options: q.options,
            urgent: q.urgent,
            answered: q.status !== "bekliyor",
            answer: q.answer,
            taskId: q.taskId,
            title: ref.title,
            projectName: ref.projectName,
            projectColor: ref.projectColor,
          });
        }
      } else {
        const ref = taskRef(a.taskId);
        if (!ref) continue;
        const base = {
          taskId: a.taskId,
          title: ref.title,
          projectName: ref.projectName,
          projectColor: ref.projectColor,
        };
        if (a.kind === "gorev") cards.push({ tur: "gorev", status: ref.task.status, ...base });
        else if (a.kind === "komut") cards.push({ tur: "komut", komut: a.command, ...base });
        else if (a.kind === "dosyalar") {
          cards.push({ tur: "dosyalar", files: listTaskFiles(a.taskId), ...base });
        } else cards.push({ tur: "iptal_onayi", status: ref.task.status, ...base });
      }
    }
    return {
      id: r.id,
      at: r.at,
      updatedAt: r.updatedAt,
      role: r.role,
      status: r.status,
      content: r.content,
      cards,
      traces,
      attachments: r.actions.flatMap((a) =>
        a.kind === "ek" ? [{ name: a.name, path: a.path, size: a.size, mime: a.mime }] : [],
      ),
    };
  });
}

/** Son mesajlar (eskiden yeniye); `before` verilirse o kimlikten eskiler. */
export function getChatMessages(before?: number, limit = CHAT_PAGE): ChatItem[] {
  const db = getDb();
  const rows = db
    .select()
    .from(chatMessages)
    .where(before ? lt(chatMessages.id, before) : undefined)
    .orderBy(desc(chatMessages.id))
    .limit(limit)
    .all()
    .reverse();
  return enrich(rows);
}

/** `since` sonrasında değişen mesajlar. */
export function chatChangesSince(since: string): ChatItem[] {
  const rows = getDb()
    .select()
    .from(chatMessages)
    .where(gt(chatMessages.updatedAt, since))
    .orderBy(chatMessages.id)
    .all();
  return enrich(rows);
}

/** Kart içeren son mesajlar (onay/soru/görev durumu değişince kartlar tazelenir). */
export function recentCardMessages(): ChatItem[] {
  const rows = getDb()
    .select()
    .from(chatMessages)
    .where(ne(chatMessages.actions, sql`'[]'`))
    .orderBy(desc(chatMessages.id))
    .limit(CHAT_PAGE)
    .all()
    .reverse();
  return enrich(rows);
}

/** Kartları etkileyen durumların imzası. */
export function cardSignature(): string {
  const row = getDb().get<{ sig: string }>(sql`
    select
      (select coalesce(max(coalesce(decided_at, created_at)), '') from approvals) || '|' ||
      (select coalesce(max(coalesce(answered_at, created_at)), '') from questions) || '|' ||
      (select coalesce(max(updated_at), '') from tasks)
      as sig
  `);
  return row?.sig ?? "";
}

export function latestChatUpdate(): string {
  const row = getDb()
    .select({ u: sql<string>`coalesce(max(${chatMessages.updatedAt}), '')` })
    .from(chatMessages)
    .get();
  return row?.u ?? "";
}
