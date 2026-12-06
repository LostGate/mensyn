// Netleştirme (PLAN 9.4 adım 1–2): proje, büyüklük, başlık; gerekirse soru.
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { projects, quotaUsage, tasks, type Task } from "@workspace/db";
import { clarificationSchema, modelFor } from "@workspace/shared";
import { loadPrompt, renderPrompt } from "@workspace/prompts";
import { runStructured, type CallResult } from "../claude/client";
import { createWorkspaceTools } from "../claude/tools";
import { assessEligibility } from "../core/fast-path";
import { decideSize, sizeLine, type HistoryTask } from "../core/sizing";
import {
  answeredQuestions,
  createQuestion,
  directivesText,
  logEvent,
  pendingQuestions,
  setRoleStatus,
  transitionTask,
} from "../db/tasks";
import { memoryForClarification } from "../memory";
import type { Context } from "./context";
import { isSelfProject } from "./self";

export function formatQa(db: Context["db"], taskId: string): string {
  const answered = answeredQuestions(db, taskId);
  if (answered.length === 0) return "(none)";
  return answered.map((q) => `S: ${q.question}\nC: ${q.answer ?? ""}`).join("\n\n");
}

export function recordUsage(
  ctx: Context,
  taskId: string,
  result: CallResult<unknown>,
  note: string,
): void {
  ctx.db
    .insert(quotaUsage)
    .values({
      source: "claude",
      taskId,
      // Abonelik kotası için önbellek yazma/okuma token'ları da girdi sayılır.
      inputTokens:
        result.usage.inputTokens + result.usage.cacheCreationTokens + result.usage.cacheReadTokens,
      outputTokens: result.usage.outputTokens,
      costEstimate: result.usage.costUsd,
      note: `${note} · ${result.model ?? "?"} · ${result.numTurns} turns · ${Math.round(result.durationMs / 1000)} s`,
    })
    .run();
}

/** Boyutlama için aynı projenin son kapanmış/iptal edilmiş görevleri. */
export function projectHistory(
  db: Context["db"],
  projectId: string,
  excludeId: string,
): HistoryTask[] {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        eq(tasks.projectId, projectId),
        inArray(tasks.status, ["kapandi", "iptal"]),
        ne(tasks.id, excludeId),
      ),
    )
    .orderBy(desc(tasks.createdAt))
    .limit(50)
    .all()
    .map((t) => ({
      title: t.title,
      size: t.size,
      status: t.status,
      minutes:
        t.completedAt && t.status === "kapandi"
          ? Math.round((Date.parse(t.completedAt) - Date.parse(t.createdAt)) / 60000)
          : null,
      attemptCount: t.attemptCount,
    }));
}

/** Görev `netlestirme` durumundadır ve bekleyen sorusu yoktur. */
export async function clarifyTask(ctx: Context, task: Task): Promise<Task> {
  const { db, env, log } = ctx;
  const projectRows = db.select().from(projects).where(ne(projects.category, "kapali")).all();
  const current = projectRows.find((p) => p.id === task.projectId);
  if (!current) throw new Error(`Project not found for the task: ${task.projectId}`);

  const projectList = projectRows
    .sort((a, b) => a.priority - b.priority)
    .map((p) => `- ${p.slug}: ${p.name} (${p.category}, priority ${p.priority})`)
    .join("\n");

  const prompt = renderPrompt(loadPrompt("clarification"), {
    projects: projectList,
    memory: memoryForClarification(current.repoPath),
    qa: formatQa(db, task.id),
    request: task.requestText,
  });
  const directives = directivesText(db, task.id);
  const fullPrompt = directives ? [prompt, directives].join("\n\n") : prompt;

  const tools = createWorkspaceTools({ db, taskId: task.id, role: "coordinator" }, ["soru_sor"]);
  setRoleStatus(db, "coordinator", "calisiyor", {
    taskId: task.id,
    currentStep: "Clarifying the request",
  });
  logEvent(db, task.id, "eylem", "Clarification started", { role: "coordinator" });

  try {
    const result = await runStructured({
      systemPrompt: loadPrompt("coordinator"),
      prompt: fullPrompt,
      schema: clarificationSchema,
      cwd: current.repoPath,
      model: modelFor("coordinator", env),
      mcpServers: tools.servers,
      allowedTools: tools.allowedTools,
      maxTurns: 6,
      onEvent: (e) =>
        logEvent(db, task.id, e.kind, e.message, {
          role: "coordinator",
          ...(e.data ? { data: e.data } : {}),
        }),
    });
    recordUsage(ctx, task.id, result, "clarification");
    const out = result.output;
    log.info({ taskId: task.id, out }, "clarification output");

    const pending = pendingQuestions(db, task.id);
    if (out.needsAnswers || pending.length > 0) {
      if (pending.length === 0) {
        // Model soru sorduğunu söyledi ama araç çağırmadı: en azından proje sorusu yarat
        createQuestion(
          db,
          task.id,
          "More information is needed to clarify the request. What would you like done?",
          [],
          true,
        );
      }
      logEvent(db, task.id, "not", "Waiting for the Director's answer", { role: "coordinator" });
      return task;
    }

    let projectId = task.projectId;
    if (out.projectSlug) {
      const chosen = projectRows.find((p) => p.slug === out.projectSlug);
      if (!chosen) {
        createQuestion(
          db,
          task.id,
          `Which project does this request belong to? (The coordinator said "${out.projectSlug}" but there is no such project.)`,
          projectRows.map((p) => p.name),
          true,
        );
        return task;
      }
      projectId = chosen.id;
    } else {
      createQuestion(
        db,
        task.id,
        "Which project does this request belong to?",
        projectRows.map((p) => p.name),
        true,
      );
      logEvent(db, task.id, "not", "Project unclear; asked the Director", { role: "coordinator" });
      return task;
    }

    // Boyut: model tahmini + deterministik sinyaller; şüphede daha kontrollü akış.
    const chosenProject = projectRows.find((p) => p.id === projectId) ?? current;
    const isSelf = isSelfProject(chosenProject, ctx.selfRoot);
    const files = out.files ?? out.fastPathFiles;
    const sizing = decideSize({
      modelSize: out.size,
      request: task.requestText,
      title: out.title,
      summary: out.summary,
      files,
      externalEffect: out.externalEffect,
      uncertainty: out.uncertainty,
      isSelf,
      history: projectHistory(db, projectId, task.id),
    });
    const size = sizing.size;

    // Hızlı yol 1. kapı: kurallar deterministik; model yalnızca ipucu verir. Şüphede normal yol.
    const verdict = assessEligibility({
      size,
      request: task.requestText,
      title: out.title,
      summary: out.summary,
      files,
      externalEffect: out.externalEffect,
      isSelf,
    });
    // Hızlı yoldan bir kez çıkan görev yeniden girmez.
    const fastPath = verdict.ok && !task.fastPathExitReason;
    const reason =
      !verdict.ok && size === "kucuk"
        ? `${sizing.reason}; not fast path: ${verdict.reason}`
        : sizing.reason;
    const line = sizeLine(size, fastPath, reason);
    logEvent(db, task.id, "not", `Size: ${line}`, { role: "coordinator" });

    return transitionTask(db, task, "planlama", {
      role: "coordinator",
      message: `Clarified: ${out.title} (${size})`,
      patch: {
        projectId,
        size,
        sizeReason: line,
        estimatedFiles: files?.length ? files : null,
        title: out.title,
        summary: out.summary,
        fastPath,
      },
    });
  } finally {
    setRoleStatus(db, "coordinator", "bosta");
  }
}
