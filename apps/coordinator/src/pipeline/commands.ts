// Direktör müdahaleleri (PLAN 8 ekran 3, 9.4; M6): Duraklat, Devam, Yönlendir, İptal, Yeniden dene.
// Web `task_commands` satırı yazar; burada durum makinesinden geçirilerek uygulanır.
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import {
  approvals,
  projects,
  questions,
  taskCommands,
  taskEvents,
  type Task,
  type TaskCommand,
} from "@workspace/db";
import { TASK_SIZES, type TaskSize, type TaskStatus } from "@workspace/shared";
import { sizeLine } from "../core/sizing";
import { PAUSABLE, canTransition, isTerminal } from "../core/state-machine";
import { getTask, logEvent, patchTask, releaseRoles, transitionTask } from "../db/tasks";
import { defaultBranch, git, removeWorktree } from "../git/worktree";
import type { Context } from "./context";
import { assertRepoReady, pushBase } from "./decide";
import { recordUpdate, scheduleSelfUpdate } from "./deploy";
import { isSelfProject } from "./self";
import { emptyProgress } from "./execute";
import { abortTask, waitUntilStopped } from "./runner";

export class CommandRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandRejected";
  }
}

const now = () => new Date().toISOString();

/** Engellenen veya duraklatılan görevin döneceği durum. */
export function resumeTarget(ctx: Context, task: Task): TaskStatus {
  if (task.resumeStatus && canTransition(task.status, task.resumeStatus)) {
    return task.resumeStatus;
  }
  const lastDelivery = ctx.db
    .select()
    .from(approvals)
    .where(and(eq(approvals.taskId, task.id), inArray(approvals.kind, ["teslim", "kritik"])))
    .orderBy(desc(approvals.createdAt))
    .get();
  // Onaylanmış ama birleştirilememiş teslim: karara dönülür, birleştirme yeniden denenir.
  if (lastDelivery?.status === "onaylandi" && task.worktreePath) return "karar";
  if (task.plan?.length && task.worktreePath) return "yurutme";
  if (task.plan?.length) return "kuyruk";
  return "netlestirme";
}

function resume(ctx: Context, task: Task, message: string): string {
  const to = resumeTarget(ctx, task);
  if (!canTransition(task.status, to)) {
    throw new CommandRejected(`Task cannot go from ${task.status} to ${to}`);
  }
  transitionTask(ctx.db, task, to, {
    role: "director",
    message,
    patch: { resumeStatus: null, error: null },
  });
  return `${task.status} → ${to}`;
}

async function cancel(ctx: Context, task: Task): Promise<string> {
  const { db } = ctx;
  if (isTerminal(task.status)) throw new CommandRejected("Task is already closed");

  if (abortTask(task.id)) await waitUntilStopped(task.id);

  if (task.worktreePath) {
    const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get();
    if (project) {
      try {
        await removeWorktree({
          repoPath: project.repoPath,
          worktreePath: task.worktreePath,
          ...(task.branch ? { branch: task.branch } : {}),
          deleteBranch: true,
        });
        logEvent(db, task.id, "eylem", "Task branch and working copy deleted", {
          role: "coordinator",
        });
      } catch (error) {
        logEvent(
          db,
          task.id,
          "hata",
          `Could not delete working copy: ${String(error).slice(0, 300)}`,
          {
            role: "coordinator",
          },
        );
      }
    }
  }

  db.update(approvals)
    .set({ status: "reddedildi", decisionNote: "Task cancelled", decidedAt: now() })
    .where(and(eq(approvals.taskId, task.id), eq(approvals.status, "bekliyor")))
    .run();
  db.update(questions)
    .set({ status: "cevaplandi", answer: "(task cancelled)", answeredAt: now() })
    .where(and(eq(questions.taskId, task.id), eq(questions.status, "bekliyor")))
    .run();
  releaseRoles(db, task.id);

  const fresh = getTask(db, task.id) ?? task;
  transitionTask(db, fresh, "iptal", {
    role: "director",
    message: "Director cancelled the task",
    patch: { worktreePath: null, resumeStatus: null },
  });
  return "cancelled";
}

/**
 * Birleştirilmiş işi geri alır: ana dalda `git revert -m 1 <birleştirme>` + push (geçmiş silinmez,
 * geri almanın kendisi de geri alınabilir). Workspace'in kendi deposuysa güncelleme yeniden kurulur.
 */
async function revertMerge(ctx: Context, task: Task): Promise<string> {
  const { db } = ctx;
  if (task.status !== "kapandi") {
    throw new CommandRejected("Only a task merged into the main branch (closed) can be reverted");
  }
  const events = db
    .select()
    .from(taskEvents)
    .where(eq(taskEvents.taskId, task.id))
    .orderBy(desc(taskEvents.id))
    .all();
  const dataOf = (e: (typeof events)[number]) =>
    (e.data ?? {}) as { mergeSha?: string; revertSha?: string };
  if (events.some((e) => dataOf(e).revertSha))
    throw new CommandRejected("This work was already reverted");
  const mergeSha = events.map(dataOf).find((d) => d.mergeSha)?.mergeSha;
  if (!mergeSha) throw new CommandRejected("Merge record not found");
  const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  if (!project) throw new CommandRejected("Project not found");

  const base = await defaultBranch(project.repoPath);
  try {
    await assertRepoReady(project, base);
  } catch (error) {
    throw new CommandRejected(error instanceof Error ? error.message : String(error));
  }
  const previousHead = await git(["rev-parse", "HEAD"], project.repoPath);
  try {
    await git(["revert", "--no-edit", "-m", "1", mergeSha], project.repoPath);
  } catch (error) {
    try {
      await git(["revert", "--abort"], project.repoPath);
    } catch {
      // geri alma hiç başlamadıysa bırakılacak bir şey yok
    }
    throw new CommandRejected(
      `Revert failed (may conflict with later changes): ${String(error).slice(0, 300)}`,
    );
  }
  const revertSha = await git(["rev-parse", "--short", "HEAD"], project.repoPath);
  logEvent(db, task.id, "eylem", `Merge reverted (${base} @ ${revertSha})`, {
    role: "director",
    data: { revertSha, mergeSha },
  });
  await pushBase(ctx, task, project, base);
  if (isSelfProject(project, ctx.selfRoot)) {
    recordUpdate(db, "planlandi", `Installing revert (${revertSha})`, revertSha);
    (ctx.selfUpdate ?? scheduleSelfUpdate)(previousHead);
  }
  return `reverted (${revertSha})`;
}

async function apply(ctx: Context, task: Task, cmd: TaskCommand): Promise<string> {
  const { db } = ctx;
  switch (cmd.kind) {
    case "duraklat": {
      if (!PAUSABLE.includes(task.status)) {
        throw new CommandRejected("Task cannot be paused in this state");
      }
      transitionTask(db, task, "duraklatildi", {
        role: "director",
        message: "Director paused the task",
        patch: { resumeStatus: task.status },
      });
      abortTask(task.id);
      releaseRoles(db, task.id);
      return `${task.status} → duraklatildi`;
    }

    case "devam": {
      if (task.status !== "duraklatildi") throw new CommandRejected("Task is not paused");
      return resume(ctx, task, "Director resumed the task");
    }

    case "yeniden_dene": {
      if (task.status !== "engellendi") throw new CommandRejected("Task is not blocked");
      return resume(ctx, task, "Director started a retry");
    }

    case "iptal":
      return cancel(ctx, task);

    case "geri_al":
      return revertMerge(ctx, task);

    case "boyut":
      return resize(ctx, task, cmd.text);

    case "revize":
      return revise(ctx, task, cmd);

    case "yonlendir": {
      const text = cmd.text?.trim();
      if (!text) throw new CommandRejected("Instruction text is empty");
      if (isTerminal(task.status)) throw new CommandRejected("Task is closed");
      if (task.status === "karar" || task.status === "plan_onayi") {
        throw new CommandRejected(
          "This task is waiting for your decision; use Revise on the approval card to request changes",
        );
      }
      logEvent(db, task.id, "not", `Instruction: ${text}`, { role: "director" });

      if (task.status === "duraklatildi" || task.status === "engellendi") {
        return `instruction added; ${resume(ctx, task, "Resumed with instruction")}`;
      }
      if (task.status === "kalite_kontrol") {
        // Talimat bir değişiklik isteğidir: KG'yi kesip talimatla düzeltme turuna dön.
        abortTask(task.id);
        const progress = task.progress ?? emptyProgress();
        progress.qaIssues = [
          {
            severity: "engel",
            description: `Director instruction: ${text}`,
            file: null,
            fix: null,
          },
        ];
        progress.fixDone = false;
        progress.qaRound = 0;
        patchTask(db, task.id, { progress });
        transitionTask(db, getTask(db, task.id) ?? task, "yurutme", {
          role: "director",
          message: "Quality check interrupted for the instruction; back to a fix round",
        });
        return "kalite_kontrol → yurutme (with instruction)";
      }
      if (task.status === "yurutme" && abortTask(task.id)) {
        logEvent(
          db,
          task.id,
          "eylem",
          "Running step stopped; it will restart with the instruction",
          {
            role: "coordinator",
          },
        );
        return "running step is restarting with the instruction";
      }
      return "instruction will be added to the next agent call";
    }
  }
}

/** Birleştirilmiş iş bu süre içinde aynı görevde revize edilebilir; sonrası yeni görev. */
export const REVISE_WINDOW_DAYS = 7;

/**
 * Teslim sonrası geri bildirim. Karar bekleyen teslim: onay "revize" olur (kartla aynı sonuç).
 * Birleştirilmiş iş: görev aynı dalda yeniden açılır (yeni dal ana daldan; oturum sürdürülür),
 * geri bildirim düzeltme turu olarak işlenir, ardından KG, deneme ortamı, kritik onay ve
 * otomatik mod kuralları aynen uygulanır. Süren görevde talimat (yonlendir) olarak iletilir.
 */
async function revise(ctx: Context, task: Task, cmd: TaskCommand): Promise<string> {
  const { db } = ctx;
  const text = cmd.text?.trim();
  if (!text) throw new CommandRejected("Feedback text is empty");

  if (task.status === "karar") {
    const pending = db
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.taskId, task.id),
          inArray(approvals.kind, ["teslim", "kritik"]),
          eq(approvals.status, "bekliyor"),
        ),
      )
      .orderBy(desc(approvals.createdAt))
      .get();
    if (!pending) throw new CommandRejected("No pending delivery decision");
    db.update(approvals)
      .set({ status: "revize", decisionNote: text, decidedAt: now() })
      .where(eq(approvals.id, pending.id))
      .run();
    logEvent(db, task.id, "not", `Feedback (chat): ${text}`, { role: "director" });
    return "delivery sent for revision";
  }

  if (task.status === "kapandi") {
    const events = db
      .select()
      .from(taskEvents)
      .where(eq(taskEvents.taskId, task.id))
      .orderBy(desc(taskEvents.id))
      .all();
    const data = events.map((e) => (e.data ?? {}) as { mergeSha?: string; revertSha?: string });
    if (!data.some((d) => d.mergeSha)) {
      throw new CommandRejected("This work was not merged into the main branch; open a new task");
    }
    if (data.some((d) => d.revertSha)) {
      throw new CommandRejected("This work was reverted; open a new task");
    }
    const closedAt = Date.parse(task.completedAt ?? task.updatedAt);
    if (Date.now() - closedAt > REVISE_WINDOW_DAYS * 86_400_000) {
      throw new CommandRejected(
        `More than ${REVISE_WINDOW_DAYS} days have passed since delivery; open a new task`,
      );
    }
    const progress = task.progress ?? emptyProgress();
    progress.qaIssues = [
      { severity: "engel", description: `Director revision: ${text}`, file: null, fix: null },
    ];
    progress.fixDone = false;
    progress.qaRound = 0;
    progress.revisionNotes = [...(progress.revisionNotes ?? []), text];
    transitionTask(db, task, "yurutme", {
      role: "director",
      message: `Post-delivery revision: ${text.slice(0, 200)}`,
      patch: { progress, completedAt: null, worktreePath: null, resumeStatus: null, error: null },
    });
    return "kapandi → yurutme (revision)";
  }

  // Süren görev: geri bildirim talimattır.
  return apply(ctx, task, { ...cmd, kind: "yonlendir", text });
}

/** Boyut değişikliğinin kabul edildiği durumlar: yürütme başlamadan önce. */
const RESIZABLE: readonly TaskStatus[] = ["planlama", "plan_onayi", "kuyruk"];

/**
 * Direktör boyutu elle değiştirir. Yürütme başladıysa ret. Plan hazırsa yeniden planlanır;
 * "küçük" hızlı yolu açar ama 2. kapı (gerçek diff) aşımda görevi yine normal yola düşürür.
 */
export function resize(ctx: Context, task: Task, text: string | null | undefined): string {
  const { db } = ctx;
  const size = text?.trim() as TaskSize;
  if (!TASK_SIZES.includes(size)) throw new CommandRejected("Size must be kucuk, orta or buyuk");
  const effective =
    task.status === "duraklatildi" ? (task.resumeStatus ?? task.status) : task.status;
  if (!RESIZABLE.includes(effective)) {
    throw new CommandRejected("Size can only be changed before execution starts");
  }
  if (task.size === size) return "size unchanged";

  const fastPath = size === "kucuk" && !task.fastPathExitReason;
  const line = sizeLine(
    size,
    fastPath,
    `Director changed it manually (${task.size ?? "none"} → ${size})`,
  );
  const patch = { size, fastPath, sizeReason: line, plan: null };
  logEvent(db, task.id, "not", `Size: ${line}`, { role: "director" });

  db.update(approvals)
    .set({
      status: "reddedildi",
      decisionNote: "Size changed; replanning",
      decidedAt: now(),
    })
    .where(
      and(
        eq(approvals.taskId, task.id),
        eq(approvals.kind, "plan"),
        eq(approvals.status, "bekliyor"),
      ),
    )
    .run();

  if (task.status === "duraklatildi") {
    patchTask(db, task.id, { ...patch, resumeStatus: "planlama" });
    return `size ${size}; will replan on resume`;
  }
  if (task.status === "planlama") {
    patchTask(db, task.id, patch);
    return `size ${size}`;
  }
  transitionTask(db, task, "planlama", {
    role: "director",
    message: `Size set to ${size}; replanning`,
    patch,
  });
  return `size ${size}; ${task.status} → planlama`;
}

/** Tikin başında bekleyen komutları sırayla uygular. */
export async function processCommands(ctx: Context): Promise<void> {
  const { db } = ctx;
  const pending = db
    .select()
    .from(taskCommands)
    .where(eq(taskCommands.status, "bekliyor"))
    .orderBy(asc(taskCommands.createdAt))
    .all();
  for (const cmd of pending) {
    const finish = (status: "uygulandi" | "reddedildi", note: string) =>
      db
        .update(taskCommands)
        .set({ status, note: note.slice(0, 500), appliedAt: now() })
        .where(eq(taskCommands.id, cmd.id))
        .run();
    const task = getTask(db, cmd.taskId);
    if (!task) {
      finish("reddedildi", "Task not found");
      continue;
    }
    try {
      finish("uygulandi", await apply(ctx, task, cmd));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      finish("reddedildi", message);
      logEvent(db, task.id, "not", `Command could not be applied (${cmd.kind}): ${message}`, {
        role: "coordinator",
      });
      if (!(error instanceof CommandRejected)) ctx.log.error({ err: error, cmd }, "command error");
    }
  }
}
