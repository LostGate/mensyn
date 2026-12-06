// Sohbetin okuduğu durum özetleri ve kısa kimlik (id öneki) çözümü.
import { and, asc, desc, eq, inArray, like, notInArray } from "drizzle-orm";
import {
  approvals,
  projects,
  questions,
  roleStatus,
  taskCommands,
  taskEvents,
  tasks,
  type Approval,
  type Db,
  type Question,
  type Task,
  readSetting,
} from "@workspace/db";
import { join } from "node:path";
import { listFiles } from "../outputs";
import { UPDATE_RECORD_KEY } from "@workspace/shared";

export const shortId = (id: string) => id.slice(0, 8);

const CLOSED = ["kapandi", "iptal"] as const;

type Resolved<T> = { ok: true; row: T } | { ok: false; error: string };

function resolveByPrefix<T extends { id: string }>(
  rows: T[],
  ref: string,
  label: string,
): Resolved<T> {
  const key = ref.trim().toLowerCase();
  if (key.length < 4) return { ok: false, error: `${label} id must be at least 4 characters.` };
  const exact = rows.find((r) => r.id === key);
  if (exact) return { ok: true, row: exact };
  const matches = rows.filter((r) => r.id.startsWith(key));
  if (matches.length === 1) return { ok: true, row: matches[0]! };
  if (matches.length === 0) return { ok: false, error: `${label} not found: ${ref}` };
  return {
    ok: false,
    error: `${label} id is ambiguous (${matches.length} matches); write a longer one.`,
  };
}

export function resolveTask(db: Db, ref: string): Resolved<Task> {
  const key = ref.trim().toLowerCase();
  const rows = db
    .select()
    .from(tasks)
    .where(like(tasks.id, `${key}%`))
    .all();
  return resolveByPrefix(rows, ref, "Task");
}

export function resolveApproval(db: Db, ref: string): Resolved<Approval> {
  const key = ref.trim().toLowerCase();
  const rows = db
    .select()
    .from(approvals)
    .where(like(approvals.id, `${key}%`))
    .all();
  return resolveByPrefix(rows, ref, "Approval");
}

export function resolveQuestion(db: Db, ref: string): Resolved<Question> {
  const key = ref.trim().toLowerCase();
  const rows = db
    .select()
    .from(questions)
    .where(like(questions.id, `${key}%`))
    .all();
  return resolveByPrefix(rows, ref, "Question");
}

export function resolveProject(db: Db, ref: string) {
  const key = ref.trim().toLocaleLowerCase("tr");
  return db
    .select()
    .from(projects)
    .all()
    .find((p) => p.slug === key || p.name.toLocaleLowerCase("tr") === key || p.id.startsWith(key));
}

function taskTitle(t: Task): string {
  return (t.title || t.requestText).replace(/\s+/g, " ").slice(0, 110);
}

/** Genel durum: projeler, bekleyen onaylar ve sorular, süren ve son kapanan görevler. */
export function statusText(db: Db, projectId?: string): string {
  const projectRows = db.select().from(projects).orderBy(asc(projects.priority)).all();
  const projectName = new Map(projectRows.map((p) => [p.id, p.name]));
  const scoped = (t: Task) => !projectId || t.projectId === projectId;
  const allTasks = db.select().from(tasks).orderBy(desc(tasks.createdAt)).all().filter(scoped);
  const taskMap = new Map(allTasks.map((t) => [t.id, t]));
  const lines: string[] = [];

  lines.push("Projects:");
  for (const p of projectRows) {
    lines.push(
      `- ${p.name} (${p.slug}) · ${p.category} · priority ${p.priority} · repo ${p.repoPath}`,
    );
  }

  const pendingApprovals = db
    .select()
    .from(approvals)
    .where(eq(approvals.status, "bekliyor"))
    .orderBy(asc(approvals.createdAt))
    .all()
    .filter((a) => taskMap.has(a.taskId));
  lines.push("", `Waiting for approval (${pendingApprovals.length}):`);
  for (const a of pendingApprovals) {
    const t = taskMap.get(a.taskId)!;
    lines.push(
      `- [approval ${shortId(a.id)}] ${a.kind} · ${projectName.get(t.projectId)} · ${taskTitle(t)} (task ${shortId(t.id)})`,
    );
  }

  const pendingQuestions = db
    .select()
    .from(questions)
    .where(eq(questions.status, "bekliyor"))
    .orderBy(asc(questions.createdAt))
    .all()
    .filter((q) => taskMap.has(q.taskId));
  lines.push("", `Questions waiting for an answer (${pendingQuestions.length}):`);
  for (const q of pendingQuestions) {
    const t = taskMap.get(q.taskId)!;
    const options = q.options.length ? ` Options: ${q.options.join(" / ")}` : "";
    lines.push(
      `- [question ${shortId(q.id)}] task ${shortId(t.id)} "${taskTitle(t)}": ${q.question}${options}`,
    );
  }

  const steps = new Map(
    db
      .select()
      .from(roleStatus)
      .all()
      .filter((r) => r.taskId && r.currentStep)
      .map((r) => [r.taskId!, `${r.role}: ${r.currentStep}`]),
  );
  const open = allTasks.filter((t) => !(CLOSED as readonly string[]).includes(t.status));
  lines.push("", `Open tasks (${open.length}):`);
  for (const t of open.slice().reverse()) {
    const step = steps.get(t.id);
    lines.push(
      `- [task ${shortId(t.id)}] ${t.status}${t.size ? ` · ${t.size}` : ""} · ${projectName.get(t.projectId)} · ${taskTitle(t)}${step ? ` — now ${step}` : ""}`,
    );
  }

  const closed = allTasks
    .filter((t) => (CLOSED as readonly string[]).includes(t.status))
    .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt))
    .slice(0, 6);
  lines.push("", "Recently closed:");
  for (const t of closed) {
    lines.push(
      `- [task ${shortId(t.id)}] ${t.status} · ${(t.completedAt ?? t.updatedAt).slice(0, 10)} · ${taskTitle(t)}`,
    );
  }

  const update = readSetting(db, UPDATE_RECORD_KEY);
  if (update) lines.push("", `Last system update: ${update}`);
  return lines.join("\n");
}

/** Tek görevin ayrıntısı: talep, plan, ilerleme, bekleyenler, son olaylar. */
export function taskDetailText(db: Db, task: Task, outputsDir?: string): string {
  const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  const lines = [
    `Task ${shortId(task.id)} · ${project?.name ?? "?"} · status ${task.status}${task.size ? ` · ${task.size}` : ""}`,
    `Title: ${task.title || "-"}`,
    `Request: ${task.requestText}`,
  ];
  if (task.summary) lines.push(`Clarification summary: ${task.summary}`);
  if (task.plan?.length) {
    const done = new Set(task.progress?.completedSteps ?? []);
    lines.push("Plan:");
    for (const s of task.plan) {
      lines.push(
        `  ${done.has(s.step) ? "✓" : "·"} ${s.step}. [${s.role}] ${s.description.slice(0, 220)}`,
      );
    }
  }
  if (task.branch) lines.push(`Branch: ${task.branch}`);
  if (outputsDir) {
    const files = listFiles(join(outputsDir, task.id));
    if (files.length) lines.push(`Delivered files: ${files.map((f) => f.ad).join(", ")}`);
  }
  if (task.resultSummary) lines.push(`Result summary: ${task.resultSummary}`);
  if (task.error) lines.push(`Error: ${task.error}`);

  const pa = db
    .select()
    .from(approvals)
    .where(and(eq(approvals.taskId, task.id), eq(approvals.status, "bekliyor")))
    .all();
  for (const a of pa) lines.push(`Pending approval: [approval ${shortId(a.id)}] ${a.kind}`);
  const pq = db
    .select()
    .from(questions)
    .where(and(eq(questions.taskId, task.id), eq(questions.status, "bekliyor")))
    .all();
  for (const q of pq) lines.push(`Pending question: [question ${shortId(q.id)}] ${q.question}`);
  const cmds = db
    .select()
    .from(taskCommands)
    .where(and(eq(taskCommands.taskId, task.id), inArray(taskCommands.kind, ["yonlendir"])))
    .all();
  for (const c of cmds) lines.push(`Director instruction: ${c.text ?? ""}`);

  const events = db
    .select()
    .from(taskEvents)
    .where(and(eq(taskEvents.taskId, task.id), notInArray(taskEvents.kind, ["log"])))
    .orderBy(desc(taskEvents.id))
    .limit(15)
    .all()
    .reverse();
  lines.push("Recent events:");
  for (const e of events) {
    lines.push(
      `  ${e.at.slice(11, 16)} ${e.kind}${e.role ? ` (${e.role})` : ""}: ${e.message.slice(0, 200)}`,
    );
  }
  return lines.join("\n");
}

/** Her turda isteme eklenen kısa özet (ayrıntı için durum aracı). */
export function briefCounts(db: Db): string {
  const approvalsCount = db
    .select({ id: approvals.id })
    .from(approvals)
    .where(eq(approvals.status, "bekliyor"))
    .all().length;
  const questionsCount = db
    .select({ id: questions.id })
    .from(questions)
    .where(eq(questions.status, "bekliyor"))
    .all().length;
  const openCount = db
    .select({ id: tasks.id })
    .from(tasks)
    .where(notInArray(tasks.status, [...CLOSED]))
    .all().length;
  return `Pending approvals ${approvalsCount} · questions awaiting an answer ${questionsCount} · open tasks ${openCount}`;
}
