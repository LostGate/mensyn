// Kalite kontrol (PLAN 9.4 adım 6): KG Mühendisi salt okunur araçlarla denetler; en fazla QA_MAX_ATTEMPTS tur.
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { projects, type Task } from "@workspace/db";
import { modelFor, qaResultSchema } from "@workspace/shared";
import { uploadsDir } from "@workspace/shared/uploads";
import { loadPrompt } from "@workspace/prompts";
import { runStructured } from "../claude/client";
import { createWorkspaceTools } from "../claude/tools";
import { isDocsOnly } from "../core/fast-path";
import { afterQualityCheck } from "../core/state-machine";
import {
  directivesText,
  expireStaleLimitApprovals,
  getTask,
  logEvent,
  patchTask,
  setRoleStatus,
  transitionTask,
} from "../db/tasks";
import { changedFiles, defaultBranch, diffStat } from "../git/worktree";
import { memoryForClarification } from "../memory";
import { OUTPUT_DIR, OUTPUT_WORK_DIR, documentToolEnv, listFiles } from "../outputs";
import { recordUsage } from "./clarify";
import type { Context } from "./context";
import { deliverTask } from "./deliver";
import {
  WORKER_EFFORT,
  emptyProgress,
  roleTools,
  taskHeaderText,
  workerSystemPrompt,
} from "./execute";
import { createPermissionGate } from "./gate";
import { isSelfProject } from "./self";
import { liveDeployCheck, runCommand, runStaging, type StagingResult } from "./staging";

/** Hızlı yol KG'si: dar kapsam, kısa tur sınırı. */
export const FAST_QA_MAX_TURNS = 30;

/**
 * Deneme ortamı atlanır mı? Yalnızca hızlı yol görevinde ve depoda yalnız belge (docs/**, kök
 * README.md) değiştiyse. Kod değişikliğinde deneme ortamı her zaman çalışır.
 */
export function skipStagingForFastPath(task: Pick<Task, "fastPath">, files: string[]): boolean {
  return task.fastPath && isDocsOnly(files);
}

/** Görev `kalite_kontrol` durumundadır. */
export async function qaTask(ctx: Context, initial: Task, abort: AbortController): Promise<void> {
  const { db, env } = ctx;
  let task = getTask(db, initial.id) ?? initial;
  const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  if (!project) throw new Error(`Project not found for the task: ${task.projectId}`);
  if (!task.worktreePath || !task.branch) throw new Error("A worktree is required for QA");
  expireStaleLimitApprovals(db, task.id);

  const progress = task.progress ?? emptyProgress();
  // Tur sayacı yalnızca KG sonucu alınınca kaydedilir: yarıda kesilen tur (yeniden başlatma,
  // duraklatma, kota) deneme hakkı yemez.
  const round = progress.qaRound + 1;

  const base = await defaultBranch(project.repoPath);
  const stat = await diffStat(task.worktreePath, base);
  const files = await changedFiles(task.worktreePath, base);
  const outputDir = join(task.worktreePath, OUTPUT_DIR);
  const outputs = listFiles(outputDir);
  const outputSection = outputs.length
    ? [
        "",
        `## Files to be given to the Director (${outputDir})`,
        outputs.map((f) => `- ${f.ad} (${Math.round(f.boyut / 1024)} KB)`).join("\n"),
        "",
        "Review these files too: open PDFs with Read; convert Office files with `belge office-pdf` and " +
          `\`belge onizleme\` into ${join(task.worktreePath, OUTPUT_WORK_DIR, "kg")}, then ` +
          "look at every page. Apply the design and verification criteria from the document guide: overflowing or " +
          "clipped text, garbled non-ASCII characters, unreadable charts, missing content and a format that does not match the request " +
          "are each a problem.",
      ]
    : [];

  const previous =
    progress.qaIssues.length > 0
      ? `\n\n## Issues found in the previous round (should be fixed)\n${progress.qaIssues.map((i) => `- [${i.severity}] ${i.description}`).join("\n")}`
      : "";

  const prompt = [
    taskHeaderText({
      title: task.title ?? "",
      projectName: project.name,
      size: task.size ?? "?",
      request: task.requestText,
      summary: task.summary ?? "",
      branch: task.branch,
      worktreePath: task.worktreePath,
      repoPath: project.repoPath,
    }),
    ...(directivesText(db, task.id) ? ["", directivesText(db, task.id)] : []),
    "",
    "## Plan",
    (task.plan ?? []).map((s) => `${s.step}. [${s.role}] ${s.description}`).join("\n"),
    "",
    "## The team's step summaries",
    progress.stepResults.map((r) => `Step ${r.step}: ${r.summary}`).join("\n\n") || "(none)",
    "",
    `## Change summary (git diff --stat ${base}...HEAD)`,
    stat || "(no changes)",
    "",
    "## Changed files",
    files.join("\n") || "(none)",
    ...outputSection,
    previous,
    "",
    "## Project memory (relevant sections)",
    memoryForClarification(project.repoPath),
    "",
    `This is quality check round ${round} (at most ${env.QA_MAX_ATTEMPTS}). Review and give the structured result.`,
  ].join("\n");

  const tools = createWorkspaceTools({ db, taskId: task.id, role: "qa_engineer" }, ["adim_bildir"]);
  setRoleStatus(db, "qa_engineer", "calisiyor", { taskId: task.id, currentStep: "Reviewing" });
  const fast = task.fastPath;
  logEvent(
    db,
    task.id,
    "eylem",
    `Quality check round ${round} started${fast ? " (fast path: light review)" : ""}`,
    { role: "qa_engineer" },
  );
  let result;
  try {
    result = await runStructured({
      systemPrompt: fast
        ? `${workerSystemPrompt("qa_engineer", task.worktreePath)}\n\n${loadPrompt("fast_qa")}`
        : workerSystemPrompt("qa_engineer", task.worktreePath),
      prompt,
      schema: qaResultSchema,
      cwd: task.worktreePath,
      model: modelFor("qa_engineer", env),
      builtinTools: roleTools("qa_engineer"),
      mcpServers: tools.servers,
      allowedTools: tools.allowedTools,
      permissionGate: createPermissionGate(ctx, task, "qa_engineer", task.worktreePath, [
        project.repoPath,
        uploadsDir(env.DB_PATH),
      ]),
      maxTurns: fast ? FAST_QA_MAX_TURNS : 120,
      effort: fast ? "medium" : WORKER_EFFORT,
      extraEnv: documentToolEnv(),
      abortController: abort,
      onEvent: (e) =>
        logEvent(db, task.id, e.kind, e.message, {
          role: "qa_engineer",
          ...(e.data ? { data: e.data } : {}),
        }),
    });
  } finally {
    setRoleStatus(db, "qa_engineer", "bosta");
  }
  recordUsage(ctx, task.id, result, `QA round ${round}`);
  progress.qaRound = round;
  patchTask(db, task.id, { progress, attemptCount: round });
  const qa = result.output;
  logEvent(
    db,
    task.id,
    qa.passed ? "log" : "hata",
    `QA result: ${qa.passed ? "passed" : "failed"} — ${qa.summary.slice(0, 400)}`,
    {
      role: "qa_engineer",
      data: { issues: qa.issues },
    },
  );

  task = getTask(db, task.id) ?? task;
  if (task.status !== "kalite_kontrol") return; // bu arada iptal/duraklatma olmuş

  // Workspace kendi deposunu değiştiriyorsa: KG geçse bile deneme ortamından geçmeli (PLAN 10).
  let staging: StagingResult | null = null;
  const self = isSelfProject(project, ctx.selfRoot);
  const skipStaging = skipStagingForFastPath(task, files);
  if (qa.passed && self && skipStaging) {
    logEvent(db, task.id, "not", "Fast path: only documents changed, staging skipped", {
      role: "qa_engineer",
    });
  }
  if (qa.passed && self && task.worktreePath && !skipStaging) {
    setRoleStatus(db, "qa_engineer", "calisiyor", {
      taskId: task.id,
      currentStep: "Installing and testing in staging",
    });
    logEvent(db, task.id, "eylem", "Staging: install, tests and a run on a separate port", {
      role: "qa_engineer",
    });
    try {
      staging = await runStaging(
        task.worktreePath,
        { run: runCommand, deployCheck: liveDeployCheck(ctx), now: Date.now },
        abort.signal,
      );
    } finally {
      setRoleStatus(db, "qa_engineer", "bosta");
    }
    if (abort.signal.aborted) return;
    for (const step of staging.steps) {
      logEvent(
        db,
        task.id,
        step.ok ? "log" : "hata",
        `Staging · ${step.name}: ${step.ok ? "passed" : "failed"} (${Math.round(step.durationMs / 1000)} s)`,
        { role: "qa_engineer", ...(step.ok ? {} : { data: { output: step.output } }) },
      );
    }
    if (!staging.ok) {
      const failed = staging.steps.find((s) => !s.ok);
      qa.passed = false;
      qa.issues = [
        {
          severity: "engel",
          description: `The "${failed?.name ?? "?"}" step failed in staging. The change cannot go live.`,
          file: null,
          fix: (failed?.output ?? "").slice(-1500) || null,
        },
      ];
    }
    task = getTask(db, task.id) ?? task;
    if (task.status !== "kalite_kontrol") return;
  }

  const next = afterQualityCheck(qa.passed, progress.qaRound, env.QA_MAX_ATTEMPTS);
  if (next === "teslim") {
    progress.qaIssues = [];
    progress.fixDone = false;
    patchTask(db, task.id, { progress });
    const delivered = transitionTask(db, task, "teslim", {
      role: "qa_engineer",
      message: staging ? "Quality check and staging passed" : "Quality check passed",
    });
    await deliverTask(ctx, delivered, staging);
    return;
  }
  progress.qaIssues = qa.issues;
  progress.fixDone = false;
  patchTask(db, task.id, { progress });
  if (next === "yurutme") {
    transitionTask(db, task, "yurutme", {
      role: "qa_engineer",
      message: `QA failed (${qa.issues.length} findings); back to a fix round`,
    });
    return;
  }
  const issueText = qa.issues.map((i) => `[${i.severity}] ${i.description}`).join("\n");
  transitionTask(db, task, "engellendi", {
    role: "qa_engineer",
    message: `QA did not pass in ${env.QA_MAX_ATTEMPTS} attempts; the Director's decision is needed`,
    patch: { error: `QA failed:\n${issueText}`.slice(0, 4000) },
  });
}
