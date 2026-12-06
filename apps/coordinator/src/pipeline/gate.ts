// İzin kapısı: sınır denetimi kararını SDK'ya köprüler. `ask` kararı `sinir` onayı yaratır ve
// Direktör karar verene kadar araç çağrısını bekletir (PLAN 6 ve 9.6: "görev bekler").
import { eq } from "drizzle-orm";
import { approvals, type Task } from "@workspace/db";
import type { RoleCode } from "@workspace/shared";
import { describeToolUse, type PermissionGate } from "../claude/client";
import { evaluateToolUse } from "../core/limits";
import { createApproval, logEvent, setRoleStatus } from "../db/tasks";
import type { Context } from "./context";

const POLL_MS = 3000;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });
}

export function createPermissionGate(
  ctx: Context,
  task: Task,
  role: RoleCode,
  worktreePath: string,
  readOnlyRoots: string[] = [],
): PermissionGate {
  return async (toolName, input, signal) => {
    const decision = evaluateToolUse(toolName, input, {
      role,
      worktreePath,
      readOnlyRoots,
      // Yalıtım: canlı veritabanı ve başka görevlerin çalışma kopyaları.
      forbiddenPaths: [ctx.env.DB_PATH, `${ctx.env.DB_PATH}-wal`, `${ctx.env.DB_PATH}-shm`],
      worktreeRoot: ctx.env.WORKTREE_DIR,
    });
    if (decision.decision === "allow") return { behavior: "allow", updatedInput: input };
    if (decision.decision === "deny") {
      logEvent(ctx.db, task.id, "not", `Denied (${toolName}): ${decision.reason}`, { role });
      return { behavior: "deny", message: decision.reason };
    }

    const what = describeToolUse(toolName, input, worktreePath) ?? toolName;
    const approvalId = createApproval(ctx.db, task.id, "sinir", `${decision.action}\n\n${what}`, {
      requestedAction: { tool: toolName, input, action: decision.action },
    });
    setRoleStatus(ctx.db, role, "bekliyor", {
      taskId: task.id,
      currentStep: `Waiting for approval: ${decision.action}`,
    });
    logEvent(ctx.db, task.id, "not", `Waiting for limit approval: ${what}`, {
      role,
      data: { approvalId },
    });

    while (!signal.aborted) {
      await sleep(POLL_MS, signal);
      const row = ctx.db.select().from(approvals).where(eq(approvals.id, approvalId)).get();
      if (!row || row.status === "bekliyor") continue;
      setRoleStatus(ctx.db, role, "calisiyor", { taskId: task.id, currentStep: "Continuing" });
      if (row.status === "onaylandi") {
        logEvent(ctx.db, task.id, "not", `Director allowed: ${decision.action}`, { role });
        return { behavior: "allow", updatedInput: input };
      }
      const note = row.decisionNote ? ` (${row.decisionNote})` : "";
      logEvent(ctx.db, task.id, "not", `Director denied: ${decision.action}${note}`, { role });
      return {
        behavior: "deny",
        message: `The Director did not allow this action${note}. Continue without doing it; mention it in your summary if needed.`,
      };
    }
    return { behavior: "deny", message: "Task cancelled." };
  };
}
