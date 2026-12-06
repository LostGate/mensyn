// Teslim kararı (PLAN 9.4 adım 8, bölüm 4 "Git ile onay eşlemesi"):
//  Onayla  → hafıza son hâline getirilir, dal ana dala birleştirilir, push edilir, worktree temizlenir.
//  Revize  → not düzeltme turuna verilir, görev yürütmeye döner.
//  Reddet  → dal ve worktree silinir; not varsa kararlar.md'ye yazılır. Ana koda dokunulmaz.
// Merge ve push yalnızca Workspace'in kendisi tarafından, Direktör onayından sonra yapılır.
import { eq } from "drizzle-orm";
import { MEMORY_FILES, memoryPathspecs } from "@workspace/shared/yerlesim";
import { projects, type Approval, type Project, type Task } from "@workspace/db";
import { afterDeliveryDecision } from "../core/state-machine";
import {
  DELIVERY_KINDS,
  getTask,
  latestDecidedApproval,
  logEvent,
  patchTask,
  pendingApproval,
  setRoleStatus,
  tasksInStatus,
  transitionTask,
} from "../db/tasks";
import {
  currentBranch,
  defaultBranch,
  git,
  hasRemote,
  MergeConflictError,
  mergeBranch,
  removeWorktree,
  trackedChanges,
} from "../git/worktree";
import { prepareMemory, recordRejection } from "../memory-write";
import { copyApprovedCad } from "../cad-delivery";
import { outputsRoot } from "../outputs";
import { join } from "node:path";
import { recordUpdate, scheduleSelfUpdate } from "./deploy";
import { isSelfProject } from "./self";
import type { Context } from "./context";
import { BlockedError, emptyProgress } from "./execute";
import { isRunning, launch } from "./runner";

export async function pushBase(
  ctx: Context,
  task: Task,
  project: Project,
  base: string,
): Promise<void> {
  if (!(await hasRemote(project.repoPath))) {
    logEvent(ctx.db, task.id, "not", "No remote configured; push skipped", {
      role: "coordinator",
    });
    return;
  }
  try {
    await git(["push", "origin", base], project.repoPath);
    logEvent(ctx.db, task.id, "eylem", `Pushed to remote (origin/${base})`, {
      role: "coordinator",
    });
  } catch (error) {
    // Birleştirme yerelde tamam; push sonraki onayda veya elle tekrar denenir.
    const detail = error instanceof Error ? error.message : String(error);
    logEvent(ctx.db, task.id, "hata", `Push failed: ${detail.slice(0, 400)}`, {
      role: "coordinator",
    });
  }
}

/** Ana depo birleştirmeye hazır mı: doğru dalda ve izlenen dosyalarda değişiklik yok. */
export async function assertRepoReady(project: Project, base: string): Promise<void> {
  const branch = await currentBranch(project.repoPath);
  if (branch !== base) {
    throw new BlockedError(
      `Main repo is on branch "${branch}"; switch to "${base}" before merging (${project.repoPath})`,
    );
  }
  const dirty = await trackedChanges(project.repoPath);
  if (dirty) {
    throw new BlockedError(
      `The main repo has uncommitted changes; commit or discard them before merging:\n${dirty.slice(0, 500)}`,
    );
  }
}

export async function approveDelivery(ctx: Context, task: Task, project: Project): Promise<void> {
  const { db } = ctx;
  if (!task.worktreePath || !task.branch) throw new BlockedError("Task has no branch/worktree");
  const base = await defaultBranch(project.repoPath);
  await assertRepoReady(project, base);

  setRoleStatus(db, "coordinator", "calisiyor", {
    taskId: task.id,
    currentStep: "Merging the approved work",
  });
  try {
    const memory = await prepareMemory(db, task, project.repoPath, "onay");
    for (const s of memory.skipped) {
      logEvent(db, task.id, "not", `Memory suggestion could not be applied: ${s}`, {
        role: "coordinator",
      });
    }
    const previousHead = await git(["rev-parse", "HEAD"], project.repoPath);
    let sha: string;
    try {
      sha = await mergeBranch(
        project.repoPath,
        task.branch,
        `Merge ${task.branch}: ${task.title || "task"}`,
      );
    } catch (error) {
      if (error instanceof MergeConflictError) {
        await rebaseAfterConflict(ctx, task, base);
        return;
      }
      throw new BlockedError(error instanceof Error ? error.message : String(error));
    }
    logEvent(db, task.id, "eylem", `Merged into main branch (${base} @ ${sha})`, {
      role: "coordinator",
      data: { mergeSha: sha, base, previousHead },
    });
    await pushBase(ctx, task, project, base);

    // Onaylanan CAD dosyaları projenin CAD klasörüne (git dışı; eski sürüm depo/_onceki'ye).
    try {
      const cad = await copyApprovedCad(
        project.repoPath,
        project.slug,
        join(outputsRoot(ctx.env.DB_PATH), task.id),
        ctx.env.WORKSPACE_ROOT,
      );
      if (cad.copied.length || cad.skipped.length) {
        logEvent(
          db,
          task.id,
          "eylem",
          `CAD files written to the project: ${cad.copied.join(", ") || "none"}${cad.skipped.length ? ` · skipped: ${cad.skipped.join(", ")}` : ""}`,
          { role: "coordinator", data: { cad } },
        );
      }
    } catch (error) {
      logEvent(
        db,
        task.id,
        "hata",
        `CAD files could not be copied: ${String(error).slice(0, 300)}`,
        {
          role: "coordinator",
        },
      );
    }

    try {
      await removeWorktree({
        repoPath: project.repoPath,
        worktreePath: task.worktreePath,
        branch: task.branch,
        deleteBranch: true,
      });
    } catch (error) {
      logEvent(
        db,
        task.id,
        "hata",
        `Worktree could not be cleaned up: ${String(error).slice(0, 300)}`,
        {
          role: "coordinator",
        },
      );
    }

    const fresh = getTask(db, task.id) ?? task;
    transitionTask(db, fresh, afterDeliveryDecision("onaylandi"), {
      role: "director",
      message: `Approved: merged into main branch (${sha})`,
      patch: { worktreePath: null, error: null },
    });

    // Workspace kendi deposunu güncellediyse: yeni sürüm bağımsız süreçte kurulur, sağlık
    // kontrolünden geçemezse otomatik geri alınır (PLAN bölüm 10).
    if (isSelfProject(project, ctx.selfRoot)) {
      recordUpdate(db, "planlandi", `Starting update (${sha})`, sha);
      logEvent(db, task.id, "eylem", "Mensyn update started; the system will restart shortly", {
        role: "coordinator",
      });
      (ctx.selfUpdate ?? scheduleSelfUpdate)(previousHead);
    }
  } finally {
    setRoleStatus(db, "coordinator", "bosta");
  }
}

/** Aynı görev için en çok bu kadar çakışma turu; sonrası Direktör'e engel olarak düşer. */
export const MAX_MERGE_CONFLICTS = 2;

/**
 * Birleştirme çakıştı (çoğunlukla paralel görev ana dalı değiştirdi): ana dala otomatik birleştirme
 * yapılmaz. Çalışma kopyasında ana dalın birleştirmesi başlatılır, çakışan dosyalar düzeltme turu
 * olarak ajana verilir; ardından KG yeniden çalışır ve teslim Direktör onayına gelir (otomatik değil).
 */
export async function rebaseAfterConflict(ctx: Context, task: Task, base: string): Promise<void> {
  const { db } = ctx;
  const wt = task.worktreePath;
  if (!wt) throw new BlockedError("Task has no worktree");
  const progress = task.progress ?? emptyProgress();
  const rounds = (progress.mergeConflicts ?? 0) + 1;
  if (rounds > MAX_MERGE_CONFLICTS) {
    throw new BlockedError(
      `Merge with the main branch conflicted ${MAX_MERGE_CONFLICTS} times; the Director needs to look`,
    );
  }
  // Temiz birleşirse yalnızca KG yeniden çalışır; çakışırsa birleştirme yarım bırakılır (ajan çözer).
  let conflicted: string[] = [];
  try {
    await git(["merge", "--no-edit", base], wt);
  } catch (error) {
    const out = await git(["diff", "--name-only", "--diff-filter=U"], wt).catch(() => "");
    conflicted = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (conflicted.length === 0) {
      await git(["merge", "--abort"], wt).catch(() => "");
      throw new BlockedError(
        `Could not merge the main branch into the task branch: ${String(error).slice(0, 300)}`,
      );
    }
  }
  progress.mergeConflicts = rounds;
  progress.qaIssues = [
    {
      severity: "engel",
      description:
        conflicted.length > 0
          ? `The main branch (${base}) changed while this task was running and the merge conflicted. A merge of ${base} was started in the working copy; conflicting files: ${conflicted.join(", ")}. Resolve the conflicts preserving the intent of both sides (leave no markers), finish the merge with 'git add' and 'git commit --no-edit', and run the tests.`
          : `The main branch (${base}) changed while this task was running; ${base} was merged into the task branch. Verify with tests that the changes still work; adapt them if needed.`,
      file: conflicted[0] ?? null,
      fix: null,
    },
  ];
  progress.fixDone = false;
  progress.qaRound = 0;
  patchTask(db, task.id, { progress });
  logEvent(
    db,
    task.id,
    "not",
    conflicted.length > 0
      ? `Conflict with the main branch (${conflicted.length} files); not merged automatically, the conflict will be resolved`
      : "Main branch had changed; merged into the task branch, quality check will rerun",
    { role: "coordinator", data: { files: conflicted } },
  );
  const fresh = getTask(db, task.id) ?? task;
  transitionTask(db, fresh, "yurutme", {
    role: "coordinator",
    message: "Conflict with the main branch: rebasing the task branch",
  });
}

export function reviseDelivery(ctx: Context, task: Task, approval: Approval): void {
  const note = approval.decisionNote?.trim() || "Director asked for a revision (no note)";
  const progress = task.progress ?? emptyProgress();
  progress.qaIssues = [
    { severity: "engel", description: `Director revision: ${note}`, file: null, fix: null },
  ];
  progress.fixDone = false;
  progress.qaRound = 0; // revize sonrası KG'ye yeniden tam hak
  progress.revisionNotes = [...(progress.revisionNotes ?? []), note];
  patchTask(ctx.db, task.id, { progress });
  transitionTask(ctx.db, task, afterDeliveryDecision("revize"), {
    role: "director",
    message: `Revision requested: ${note.slice(0, 200)}`,
  });
}

export async function rejectDelivery(
  ctx: Context,
  task: Task,
  project: Project,
  approval: Approval,
): Promise<void> {
  const { db } = ctx;
  if (task.worktreePath) {
    await removeWorktree({
      repoPath: project.repoPath,
      worktreePath: task.worktreePath,
      ...(task.branch ? { branch: task.branch } : {}),
      deleteBranch: true,
    });
    logEvent(db, task.id, "eylem", "Task branch and working copy deleted", {
      role: "coordinator",
    });
  }

  const note = approval.decisionNote?.trim();
  if (note) {
    const base = await defaultBranch(project.repoPath);
    const onBase = (await currentBranch(project.repoPath)) === base;
    const dirty = await trackedChanges(project.repoPath, memoryPathspecs(MEMORY_FILES.decisions));
    if (onBase && !dirty) {
      const committed = await recordRejection(project.repoPath, task.title || "task", note);
      if (committed) {
        logEvent(db, task.id, "eylem", "Rejection reason written to kararlar.md", {
          role: "coordinator",
        });
        await pushBase(ctx, task, project, base);
      }
    } else {
      logEvent(
        db,
        task.id,
        "hata",
        "Could not write the rejection reason to kararlar.md (main repo is on another branch or kararlar.md has uncommitted changes)",
        { role: "coordinator" },
      );
    }
  }

  const fresh = getTask(db, task.id) ?? task;
  transitionTask(db, fresh, afterDeliveryDecision("reddedildi"), {
    role: "director",
    message: note ? `Rejected: ${note.slice(0, 200)}` : "Rejected",
    patch: { worktreePath: null },
  });
}

/** Tek görevin teslim kararını uygular (testler de bunu doğrudan çağırır). */
export async function applyDeliveryDecision(ctx: Context, task: Task): Promise<void> {
  const decided = latestDecidedApproval(ctx.db, task.id, DELIVERY_KINDS);
  if (!decided || decided.status === "bekliyor") return;
  const project = ctx.db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  if (!project) throw new Error(`Task project not found: ${task.projectId}`);

  switch (decided.status) {
    case "onaylandi":
      await approveDelivery(ctx, task, project);
      break;
    case "revize":
      reviseDelivery(ctx, task, decided);
      break;
    case "reddedildi":
      await rejectDelivery(ctx, task, project, decided);
      break;
  }
}

/** Tik: kararı verilmiş teslimleri arka planda işler. */
export function dispatchDeliveryDecisions(
  ctx: Context,
  onError: (taskId: string, error: unknown) => void,
): void {
  for (const task of tasksInStatus(ctx.db, "karar")) {
    if (isRunning(task.id)) continue;
    if (pendingApproval(ctx.db, task.id, DELIVERY_KINDS)) continue;
    const decided = latestDecidedApproval(ctx.db, task.id, DELIVERY_KINDS);
    if (!decided || decided.status === "bekliyor") continue;
    launch(
      task.id,
      task.projectId,
      () => applyDeliveryDecision(ctx, task),
      (e) => onError(task.id, e),
    );
  }
}
