// Koordinatör döngüsünün bir tiki (PLAN 9.4). Kararlar ve bekleyenler işlenir, kapasite varsa
// kuyruktan görev başlatılır (arka planda), sonra tek bir koordinatör Claude çağrısı yapılır.
import { notInArray } from "drizzle-orm";
import { projects, tasks, type Task } from "@workspace/db";
import type { TaskStatus } from "@workspace/shared";
import {
  ClaudeCallError,
  QuotaExceededError,
  isQuotaMessage,
  parseResetTime,
} from "../claude/client";
import { afterPlanDecision } from "../core/state-machine";
import {
  DELIVERY_KINDS,
  StaleTaskError,
  getTask,
  latestDecidedApproval,
  logEvent,
  pendingApproval,
  pendingQuestions,
  tasksInStatus,
  transitionTask,
} from "../db/tasks";
import { clarifyTask } from "./clarify";
import { dispatchDeliveryDecisions } from "./decide";
import { deliverTask } from "./deliver";
import type { Context } from "./context";
import { BlockedError, executeTask } from "./execute";
import { planTask } from "./plan";
import { qaTask } from "./qa";
import { isRunning, launch, runningCount, runningTaskIds } from "./runner";
import { canRunAlongside, parallelLimit, type ScheduleTask } from "./schedule";
import { isSelfProject } from "./self";
import { currentUsagePeak } from "../usage";

const QUOTA_BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000];

interface QuotaWait {
  resumeTo: TaskStatus;
  resetsAt: string | null;
  attempt: number;
  waitUntil: string;
}

/** Plan onayı kararlarını uygular (web yalnızca approvals satırını günceller). */
function applyPlanDecisions(ctx: Context): void {
  for (const task of tasksInStatus(ctx.db, "plan_onayi")) {
    if (pendingApproval(ctx.db, task.id, "plan")) continue;
    const decided = latestDecidedApproval(ctx.db, task.id, "plan");
    if (!decided || decided.status === "bekliyor") continue;
    const next = afterPlanDecision(decided.status);
    transitionTask(ctx.db, task, next, {
      role: "director",
      message:
        decided.status === "onaylandi"
          ? "Plan approved, queued"
          : decided.status === "revize"
            ? "Plan revision requested"
            : "Plan rejected, task cancelled",
    });
  }
}

/** Kota beklemesindeki görevleri süresi dolunca geri alır. */
function resumeQuotaWaits(ctx: Context): void {
  for (const task of tasksInStatus(ctx.db, "kota_bekliyor")) {
    const wait = readQuotaWait(task);
    if (!wait) continue;
    if (new Date(wait.waitUntil).getTime() > Date.now()) continue;
    transitionTask(ctx.db, task, wait.resumeTo, {
      role: "coordinator",
      message: "Quota wait is over, resuming",
    });
  }
}

function readQuotaWait(task: Task): QuotaWait | null {
  if (!task.error) return null;
  try {
    const parsed = JSON.parse(task.error) as { quotaWait?: QuotaWait };
    return parsed.quotaWait ?? null;
  } catch {
    return null;
  }
}

function enterQuotaWait(ctx: Context, task: Task, error: QuotaExceededError): void {
  const prev = readQuotaWait(task);
  const attempt = (prev?.attempt ?? 0) + 1;
  const backoff = QUOTA_BACKOFF_MS[Math.min(attempt - 1, QUOTA_BACKOFF_MS.length - 1)]!;
  const waitUntil = error.resetsAt
    ? Math.max(error.resetsAt.getTime(), Date.now() + 30_000)
    : Date.now() + backoff;
  const wait: QuotaWait = {
    resumeTo: task.status,
    resetsAt: error.resetsAt?.toISOString() ?? null,
    attempt,
    waitUntil: new Date(waitUntil).toISOString(),
  };
  transitionTask(ctx.db, task, "kota_bekliyor", {
    role: "coordinator",
    message: `Quota exhausted; will retry after ${new Date(waitUntil).toLocaleTimeString("en-GB")}`,
    patch: { error: JSON.stringify({ quotaWait: wait, message: error.message }) },
  });
}

function block(ctx: Context, task: Task, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  ctx.log.error({ taskId: task.id, err: error }, "task blocked");
  logEvent(ctx.db, task.id, "hata", message.slice(0, 2000), { role: "coordinator" });
  if (["engellendi", "iptal", "kapandi", "duraklatildi"].includes(task.status)) return;
  transitionTask(ctx.db, task, "engellendi", {
    role: "coordinator",
    message: "Blocked: " + message.slice(0, 200),
    patch: { error: message },
  });
}

/** Hata → kota beklemesi veya engellendi; görevin güncel hâli üzerinden. */
function handleFailure(ctx: Context, taskId: string, error: unknown): void {
  const fresh = getTask(ctx.db, taskId);
  if (!fresh) return;
  if (error instanceof StaleTaskError) {
    ctx.log.info(
      { taskId, err: error.message },
      "task changed in the meantime; step result not applied",
    );
    return;
  }
  if (error instanceof QuotaExceededError) {
    enterQuotaWait(ctx, fresh, error);
  } else if (isQuotaMessage(error)) {
    const text = error instanceof Error ? error.message : String(error);
    enterQuotaWait(ctx, fresh, new QuotaExceededError(text.slice(0, 300), parseResetTime(text)));
  } else if (
    error instanceof BlockedError ||
    error instanceof ClaudeCallError ||
    error instanceof Error
  ) {
    block(ctx, fresh, error);
  } else {
    block(ctx, fresh, new Error(String(error)));
  }
}

async function runStep(
  ctx: Context,
  task: Task,
  step: (c: Context, t: Task) => Promise<Task>,
): Promise<void> {
  try {
    await step(ctx, task);
  } catch (error) {
    handleFailure(ctx, task.id, error);
  }
}

/** Kuyruktan başlatma ve yarım kalan yürütme/KG işlerini arka planda sürdürme (PLAN 9.4 eşzamanlılık). */
function dispatchExecutions(ctx: Context): void {
  const projectRows = ctx.db.select().from(projects).all();
  const priorities = new Map(projectRows.map((p) => [p.id, p.priority]));
  const selfProjectId = projectRows.find((p) => isSelfProject(p, ctx.selfRoot))?.id ?? null;
  const openIds = new Set(
    ctx.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(notInArray(tasks.status, ["kapandi", "iptal"]))
      .all()
      .map((r) => r.id),
  );
  // Kota kancası: kalan plan kotası azaldıkça eşzamanlı görev sayısı kısılır.
  const limit = parallelLimit(ctx.env.MAX_PARALLEL_TASKS, currentUsagePeak(ctx.db));
  const schedule = (t: Task): ScheduleTask => ({
    id: t.id,
    projectId: t.projectId,
    parentId: t.parentId,
    size: t.size,
    estimatedFiles: t.estimatedFiles,
  });
  const byPriority = (a: Task, b: Task) =>
    (priorities.get(a.projectId) ?? 999) - (priorities.get(b.projectId) ?? 999) ||
    a.createdAt.localeCompare(b.createdAt);

  // Aynı projede yalnızca bağımsızlığı gösterilen görevler yan yana yürür; şüphede seri.
  const canStart = (t: Task) => {
    if (runningCount() >= limit) return false;
    const running = runningTaskIds()
      .map((id) => getTask(ctx.db, id))
      .filter((r): r is Task => r !== undefined)
      .map(schedule);
    return canRunAlongside(schedule(t), running, { selfProjectId, openIds }).ok;
  };

  // Yarım kalanlar (yeniden başlatma, kota beklemesi sonrası, düzeltme turu)
  for (const task of [...tasksInStatus(ctx.db, "yurutme")].sort(byPriority)) {
    if (isRunning(task.id) || !canStart(task)) continue;
    launch(
      task.id,
      task.projectId,
      (abort) => executeTask(ctx, task, abort),
      (e) => handleFailure(ctx, task.id, e),
    );
  }
  for (const task of [...tasksInStatus(ctx.db, "kalite_kontrol")].sort(byPriority)) {
    if (isRunning(task.id) || !canStart(task)) continue;
    launch(
      task.id,
      task.projectId,
      (abort) => qaTask(ctx, task, abort),
      (e) => handleFailure(ctx, task.id, e),
    );
  }
  // Teslim paketi hazırlanırken yarıda kalanlar (yeniden başlatma): paket yeniden hazırlanır.
  for (const task of tasksInStatus(ctx.db, "teslim")) {
    if (isRunning(task.id)) continue;
    if (pendingApproval(ctx.db, task.id, DELIVERY_KINDS)) {
      transitionTask(ctx.db, task, "karar", {
        role: "coordinator",
        message: "Delivery package ready, waiting for the Director's decision",
      });
      continue;
    }
    launch(
      task.id,
      task.projectId,
      () => deliverTask(ctx, task),
      (e) => handleFailure(ctx, task.id, e),
    );
  }
  // Kuyruk
  for (const task of [...tasksInStatus(ctx.db, "kuyruk")].sort(byPriority)) {
    if (!canStart(task)) continue;
    const started = transitionTask(ctx.db, task, "yurutme", {
      role: "coordinator",
      message: "Execution started",
    });
    launch(
      task.id,
      task.projectId,
      (abort) => executeTask(ctx, started, abort),
      (e) => handleFailure(ctx, task.id, e),
    );
  }
}

/** Bir tik. */
export async function processTick(ctx: Context): Promise<void> {
  applyPlanDecisions(ctx);
  resumeQuotaWaits(ctx);

  for (const task of tasksInStatus(ctx.db, "talep")) {
    transitionTask(ctx.db, task, "netlestirme", {
      role: "coordinator",
      message: "Queued for clarification",
    });
  }

  dispatchDeliveryDecisions(ctx, (taskId, e) => handleFailure(ctx, taskId, e));
  dispatchExecutions(ctx);

  // Koordinatörün kendi çağrıları: tik başına bir tane.
  const planning = tasksInStatus(ctx.db, "planlama")[0];
  if (planning) {
    await runStep(ctx, planning, planTask);
    return;
  }
  const clarifying = tasksInStatus(ctx.db, "netlestirme").find(
    (t) => pendingQuestions(ctx.db, t.id).length === 0,
  );
  if (clarifying) {
    await runStep(ctx, clarifying, clarifyTask);
  }
}
