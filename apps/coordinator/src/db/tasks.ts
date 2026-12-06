// Görev ve olay yazımı: her durum geçişi state-machine ile doğrulanır ve task_events'e işlenir.
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  approvals,
  questions,
  roleStatus,
  taskCommands,
  taskEvents,
  tasks,
  type Db,
  type Task,
} from "@workspace/db";
import type { ApprovalKind, EventKind, RoleCode, RoleState, TaskStatus } from "@workspace/shared";
import { assertTransition } from "../core/state-machine";

const now = () => new Date().toISOString();

export function logEvent(
  db: Db,
  taskId: string,
  kind: EventKind,
  message: string,
  options: { role?: RoleCode; data?: Record<string, unknown> } = {},
): void {
  db.insert(taskEvents)
    .values({ taskId, kind, message, role: options.role ?? null, data: options.data ?? null })
    .run();
}

export class StaleTaskError extends Error {
  constructor(
    public readonly taskId: string,
    public readonly expected: TaskStatus,
    public readonly actual: TaskStatus,
  ) {
    super(`Task status changed: expected ${expected}, current ${actual}`);
    this.name = "StaleTaskError";
  }
}

export function transitionTask(
  db: Db,
  task: Task,
  to: TaskStatus,
  options: { message?: string; role?: RoleCode; patch?: Partial<typeof tasks.$inferInsert> } = {},
): Task {
  // Görev bu arada başka bir yoldan değişmiş olabilir (ör. Direktör duraklattı); eski bilgiyle yazılmaz.
  const current = db
    .select({ status: tasks.status })
    .from(tasks)
    .where(eq(tasks.id, task.id))
    .get();
  if (current && current.status !== task.status) {
    throw new StaleTaskError(task.id, task.status, current.status);
  }
  assertTransition(task.status, to);
  const patch = {
    ...options.patch,
    status: to,
    updatedAt: now(),
    ...(to === "kapandi" || to === "iptal" ? { completedAt: now() } : {}),
  };
  db.update(tasks).set(patch).where(eq(tasks.id, task.id)).run();
  logEvent(db, task.id, "durum", options.message ?? `${task.status} → ${to}`, {
    ...(options.role ? { role: options.role } : {}),
    data: { from: task.status, to },
  });
  return { ...task, ...patch } as Task;
}

export function patchTask(db: Db, taskId: string, patch: Partial<typeof tasks.$inferInsert>): void {
  db.update(tasks)
    .set({ ...patch, updatedAt: now() })
    .where(eq(tasks.id, taskId))
    .run();
}

export function getTask(db: Db, taskId: string): Task | undefined {
  return db.select().from(tasks).where(eq(tasks.id, taskId)).get();
}

export function tasksInStatus(db: Db, status: TaskStatus): Task[] {
  return db
    .select()
    .from(tasks)
    .where(eq(tasks.status, status))
    .orderBy(asc(tasks.createdAt))
    .all();
}

export function createQuestion(
  db: Db,
  taskId: string,
  question: string,
  options: string[],
  urgent: boolean,
): string {
  const id = crypto.randomUUID();
  db.insert(questions).values({ id, taskId, question, options, urgent }).run();
  logEvent(db, taskId, "not", `Soru soruldu: ${question}`, {
    role: "coordinator",
    data: { questionId: id, options, urgent },
  });
  return id;
}

export function pendingQuestions(db: Db, taskId: string) {
  return db
    .select()
    .from(questions)
    .where(and(eq(questions.taskId, taskId), eq(questions.status, "bekliyor")))
    .all();
}

export function answeredQuestions(db: Db, taskId: string) {
  return db
    .select()
    .from(questions)
    .where(and(eq(questions.taskId, taskId), eq(questions.status, "cevaplandi")))
    .orderBy(asc(questions.createdAt))
    .all();
}

export function createApproval(
  db: Db,
  taskId: string,
  kind: ApprovalKind,
  summary: string,
  extra: {
    previews?: unknown[];
    memoryDiff?: string;
    requestedAction?: Record<string, unknown>;
  } = {},
): string {
  const id = crypto.randomUUID();
  db.insert(approvals)
    .values({
      id,
      taskId,
      kind,
      summary,
      previews: extra.previews ?? [],
      memoryDiff: extra.memoryDiff ?? null,
      requestedAction: extra.requestedAction ?? null,
    })
    .run();
  logEvent(db, taskId, "not", `Onay istendi (${kind})`, {
    role: "coordinator",
    data: { approvalId: id },
  });
  return id;
}

/** Teslim ailesi: olağan teslim ve korumalı çekirdeğe dokunan kritik teslim (PLAN bölüm 10). */
export const DELIVERY_KINDS: ApprovalKind[] = ["teslim", "kritik"];

export function pendingApproval(db: Db, taskId: string, kind: ApprovalKind | ApprovalKind[]) {
  const kinds = Array.isArray(kind) ? kind : [kind];
  return db
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.taskId, taskId),
        inArray(approvals.kind, kinds),
        eq(approvals.status, "bekliyor"),
      ),
    )
    .get();
}

export function latestDecidedApproval(db: Db, taskId: string, kind: ApprovalKind | ApprovalKind[]) {
  const kinds = Array.isArray(kind) ? kind : [kind];
  return db
    .select()
    .from(approvals)
    .where(and(eq(approvals.taskId, taskId), inArray(approvals.kind, kinds)))
    .all()
    .filter((a) => a.status !== "bekliyor")
    .sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""))[0];
}

export function setRoleStatus(
  db: Db,
  role: RoleCode,
  status: RoleState,
  extra: { taskId?: string | null; currentStep?: string | null } = {},
): void {
  const patch = {
    status,
    taskId: extra.taskId ?? null,
    currentStep: extra.currentStep ?? null,
    startedAt: status === "calisiyor" ? now() : null,
  };
  db.insert(roleStatus)
    .values({ role, ...patch })
    .onConflictDoUpdate({ target: roleStatus.role, set: patch })
    .run();
}

/**
 * Yarıda kalmış ajan çağrılarından kalan `sinir` onaylarını geçersiz sayar. Yürütme/KG yeniden
 * başladığında çağrılır: o onayları bekleyen SDK çağrısı artık yok.
 */
export function expireStaleLimitApprovals(db: Db, taskId: string): number {
  const stale = db
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.taskId, taskId),
        eq(approvals.kind, "sinir"),
        eq(approvals.status, "bekliyor"),
      ),
    )
    .all();
  for (const a of stale) {
    db.update(approvals)
      .set({
        status: "reddedildi",
        decisionNote: "Invalid: the agent call was restarted",
        decidedAt: now(),
      })
      .where(eq(approvals.id, a.id))
      .run();
  }
  if (stale.length) {
    logEvent(db, taskId, "not", `${stale.length} old limit approval(s) marked invalid`, {
      role: "coordinator",
    });
  }
  return stale.length;
}

/** Görevin verilen türdeki tüm onay kayıtlarının sayısı (durumdan bağımsız). */
export function countApprovals(db: Db, taskId: string, kind: ApprovalKind): number {
  return db
    .select({ id: approvals.id })
    .from(approvals)
    .where(and(eq(approvals.taskId, taskId), eq(approvals.kind, kind)))
    .all().length;
}

/** Görevde çalışan rolleri boşa çıkarır (duraklatma, iptal). */
export function releaseRoles(db: Db, taskId: string): void {
  db.update(roleStatus)
    .set({ status: "bosta", taskId: null, currentStep: null, startedAt: null })
    .where(eq(roleStatus.taskId, taskId))
    .run();
}

/**
 * Direktör'ün "Yönlendir" talimatları (PLAN 9.4): sonraki her ajan çağrısının istemine eklenir.
 * Talimat yoksa boş metin döner.
 */
export function directivesText(db: Db, taskId: string): string {
  const rows = db
    .select()
    .from(taskCommands)
    .where(
      and(
        eq(taskCommands.taskId, taskId),
        // Talimatlar ve sohbetten gelen geri bildirimler (revize) ajana aynı listede verilir.
        inArray(taskCommands.kind, ["yonlendir", "revize"]),
        eq(taskCommands.status, "uygulandi"),
      ),
    )
    .orderBy(asc(taskCommands.createdAt))
    .all();
  if (rows.length === 0) return "";
  const lines = rows.map(
    (r) => `- [${new Date(r.createdAt).toLocaleString("tr-TR")}] ${r.text ?? ""}`,
  );
  return [
    "## The Director's instructions (take priority)",
    "The instructions below come before the plan and earlier notes; if they conflict, follow the instruction.",
    ...lines,
  ].join("\n");
}
