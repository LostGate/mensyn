// Planlama (PLAN 9.4 adım 3–4): zod şemalı plan; orta/büyük görevler plan onayına gider.
import { eq } from "drizzle-orm";
import { projects, type Task } from "@workspace/db";
import { modelFor, planSchema, type PlanStep } from "@workspace/shared";
import { loadPrompt, renderPrompt } from "@workspace/prompts";
import { runStructured } from "../claude/client";
import { afterPlanning } from "../core/state-machine";
import {
  createApproval,
  directivesText,
  getTask,
  latestDecidedApproval,
  logEvent,
  setRoleStatus,
  transitionTask,
} from "../db/tasks";
import { memoryForPlanning } from "../memory";
import { preferenceNotesForTeam } from "../prefs";
import { formatQa, recordUsage } from "./clarify";
import type { Context } from "./context";

/** Hızlı yol görevinin tek adımlık planı: işi tek işçi (Yazılım Mühendisi) yapar. */
export function fastPathPlan(task: Pick<Task, "title" | "summary" | "requestText">): PlanStep[] {
  const title = (task.title ?? "Small task").slice(0, 80);
  return [
    {
      step: 1,
      role: "software_engineer",
      title,
      description: `${task.summary ?? title}\n\nRequest: ${task.requestText}`.slice(0, 2000),
      estimatedMinutes: 5,
    },
  ];
}

/** Görev `planlama` durumundadır; büyüklük ve başlık atanmıştır. */
export async function planTask(ctx: Context, task: Task): Promise<Task> {
  const { db, env, log } = ctx;
  const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  if (!project) throw new Error(`Project not found for the task: ${task.projectId}`);
  if (!task.size || !task.title) throw new Error("Size and title are required for planning");

  // Hızlı yol: planlama çağrısı yok; kayıt ve arayüz tutarlılığı için tek adımlık otomatik plan.
  if (task.fastPath && task.size === "kucuk") {
    const steps = fastPathPlan(task);
    return transitionTask(db, task, afterPlanning(task.size), {
      role: "coordinator",
      message: "Fast path: automatic single-step plan",
      patch: { plan: steps },
    });
  }

  const revision = latestDecidedApproval(db, task.id, "plan");
  const revisionNote =
    revision?.status === "revize" && revision.decisionNote
      ? `\n\n### The Director's note on the previous plan\n${revision.decisionNote}\n(Revise the plan according to this note.)`
      : "";

  const prompt =
    renderPrompt(loadPrompt("planning"), {
      title: task.title,
      size: task.size,
      project: `${project.name} (${project.slug})`,
      summary: task.summary ?? "(no summary)",
      request: task.requestText,
      qa: formatQa(db, task.id),
      memory: memoryForPlanning(project.repoPath),
    }) +
    revisionNote +
    (directivesText(db, task.id) ? `\n\n${directivesText(db, task.id)}` : "") +
    (preferenceNotesForTeam(db) ? `\n\n${preferenceNotesForTeam(db)}` : "");

  setRoleStatus(db, "coordinator", "calisiyor", { taskId: task.id, currentStep: "Planning" });
  logEvent(db, task.id, "eylem", "Planning started", { role: "coordinator" });
  try {
    const result = await runStructured({
      systemPrompt: loadPrompt("coordinator"),
      prompt,
      schema: planSchema,
      cwd: project.repoPath,
      model: modelFor("coordinator", env),
      maxTurns: 3,
      effort: "high",
      onEvent: (e) => logEvent(db, task.id, e.kind, e.message, { role: "coordinator" }),
    });
    recordUsage(ctx, task.id, result, "planning");
    // Direktör planlama sürerken boyutu değiştirdiyse bu plan eski boyuta göredir: yeniden planlanır.
    const current = getTask(db, task.id);
    if (current && current.status === "planlama" && current.size !== task.size) {
      logEvent(db, task.id, "not", "Size changed; replanning", { role: "coordinator" });
      return current;
    }
    const plan = result.output;
    log.info({ taskId: task.id, steps: plan.steps.length }, "plan ready");

    if (plan.learningOpportunity) {
      logEvent(db, task.id, "not", `Learning opportunity: ${plan.learningOpportunity}`, {
        role: "coordinator",
      });
    }
    if (plan.notes) {
      logEvent(db, task.id, "not", `Plan note: ${plan.notes}`, { role: "coordinator" });
    }

    const next = afterPlanning(task.size);
    const totalMinutes = plan.steps.reduce((s, st) => s + st.estimatedMinutes, 0);
    const stepLines = plan.steps
      .map((s) => `${s.step}. [${s.role}] ${s.description} (~${s.estimatedMinutes} min)`)
      .join("\n");
    const updated = transitionTask(db, task, next, {
      role: "coordinator",
      message: `Plan ready: ${plan.steps.length} steps, ~${totalMinutes} min`,
      patch: { plan: plan.steps },
    });

    if (next === "plan_onayi") {
      createApproval(
        db,
        task.id,
        "plan",
        `${task.title}\n\n${stepLines}\n\nEstimated time: ~${totalMinutes} min`,
        {
          previews: [
            {
              type: "plan",
              steps: plan.steps,
              learningOpportunity: plan.learningOpportunity,
              notes: plan.notes,
            },
          ],
        },
      );
    }
    return updated;
  } finally {
    setRoleStatus(db, "coordinator", "bosta");
  }
}
