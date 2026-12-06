// Yürütme (PLAN 9.4 adım 5): plan tek, sürekli bir ajan oturumunda yapılacaklar listesi olarak
// yürür; ajan her adımı `adim_tamamla` ile işaretler, ilerleme `tasks.progress`'e canlı yazılır.
// Oturum kimliği saklanır: duraklatma, talimat, kota veya yeniden başlatmadan sonra oturum
// sürdürülür; sürdürülemezse kalan adımlarla yeni oturum açılır.
import { eq } from "drizzle-orm";
import { projects, type Project, type Task } from "@workspace/db";
import {
  MODEL_IDS,
  modelFor,
  stepResultSchema,
  type PlanStep,
  type RoleCode,
  type TaskProgress,
} from "@workspace/shared";
import { join } from "node:path";
import { loadPrompt, renderPrompt, type PromptName } from "@workspace/prompts";
import { QuotaExceededError, runStructured } from "../claude/client";
import { createWorkspaceTools, type StepDone } from "../claude/tools";
import { checkDiff, exitReasonText, type FastPathVerdict } from "../core/fast-path";
import { commitAll, createWorktree, defaultBranch, diffNumstat, git } from "../git/worktree";
import {
  countApprovals,
  directivesText,
  expireStaleLimitApprovals,
  getTask,
  logEvent,
  patchTask,
  setRoleStatus,
  transitionTask,
} from "../db/tasks";
import { memoryForPlanning } from "../memory";
import { uploadsDir } from "@workspace/shared/uploads";
import { preferenceNotesForTeam } from "../prefs";
import { OUTPUT_DIR, documentToolEnv, listFiles } from "../outputs";
import { recordUsage } from "./clarify";
import type { Context } from "./context";
import { createPermissionGate } from "./gate";
import { isSelfProject } from "./self";

export class BlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedError";
  }
}

export function emptyProgress(): TaskProgress {
  return { completedSteps: [], stepResults: [], qaRound: 0, qaIssues: [], fixDone: false };
}

const ROLE_PROMPTS: Partial<Record<RoleCode, PromptName>> = {
  software_engineer: "software_engineer",
  research_analyst: "research_analyst",
  qa_engineer: "qa_engineer",
  mechanical_engineer: "mechanical_engineer",
  electronics_engineer: "electronics_engineer",
};

const ROLE_TOOLS: Partial<Record<RoleCode, string[]>> = {
  software_engineer: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "WebFetch", "WebSearch"],
  // Ar-Ge de rapor/sunum üretip doğrulayabilsin diye komut çalıştırır (aynı sınırlarla).
  research_analyst: ["Read", "Write", "Edit", "Bash", "Grep", "Glob", "WebSearch", "WebFetch"],
  qa_engineer: ["Read", "Grep", "Glob", "Bash"],
  mechanical_engineer: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "WebFetch", "WebSearch"],
  electronics_engineer: ["Read", "Edit", "Write", "Bash", "Grep", "Glob", "WebFetch", "WebSearch"],
};

/** Aşama 1'de aktif olmayan roller Yazılım Mühendisi'ne düşer (not düşülür). */
export function resolveWorkerRole(role: RoleCode): RoleCode {
  return role in ROLE_PROMPTS && role !== "qa_engineer" ? role : "software_engineer";
}

export function roleTools(role: RoleCode): string[] {
  return ROLE_TOOLS[role] ?? ROLE_TOOLS.software_engineer!;
}

export function rolePrompt(role: RoleCode): string {
  return loadPrompt(ROLE_PROMPTS[role] ?? "software_engineer");
}

/** Dosya üretebilen rollerin sistem istemi: rol istemi + belge üretim rehberi. */
export function workerSystemPrompt(role: RoleCode, worktreePath: string): string {
  const guide = renderPrompt(loadPrompt("document_guide"), {
    cikti_klasoru: join(worktreePath, OUTPUT_DIR),
  });
  return `${rolePrompt(role)}

${guide}`;
}

/** Uzun ve çok adımlı işler için sınırlar (Opus, derin akıl yürütme). */
export const WORKER_MAX_TURNS = 300;
export const WORKER_EFFORT = "high" as const;
/** Hızlı yol işçisi: tek dosyalık iş için dar tur sınırı. */
export const FAST_WORKER_MAX_TURNS = 60;
/** Tek oturumlu yürütmenin üst tur sınırı (adım başına sınır × kalan adım, en çok bu). */
export const SESSION_MAX_TURNS = 900;

/** Karışık planlarda oturumu yürüten uzman rol (aracını bilir, kod da yazabilir); öncelik sırası. */
const SPECIALISTS: readonly RoleCode[] = ["mechanical_engineer", "electronics_engineer"];

/**
 * Oturumun rolü: kalan adımların hepsi aynı roldeyse o. Karışıksa uzman rollerden ilki (Mekanik,
 * sonra Elektronik), yoksa Yazılım Mühendisi.
 */
export function sessionRole(steps: readonly PlanStep[]): RoleCode {
  const roles = new Set(steps.map((s) => resolveWorkerRole(s.role)));
  const [only] = roles;
  if (roles.size === 1 && only) return only;
  const specialist = SPECIALISTS.find((r) => roles.has(r));
  return specialist ?? "software_engineer";
}

/** Tek oturumun tur sınırı: adım başına sınır korunur (kalan adım sayısıyla çarpılır). */
export function sessionMaxTurns(remaining: number, fast: boolean): number {
  if (fast) return FAST_WORKER_MAX_TURNS;
  return Math.min(WORKER_MAX_TURNS * Math.max(remaining, 1), SESSION_MAX_TURNS);
}

/**
 * Hızlı yol 2. kapı: yürütme sonrası gerçek diff denetimi. Görev hızlı yolda değilse null.
 * Ölçüt aşılırsa (veya denetlenemezse) görev hızlı yoldan çıkar, nedeni kaydedilir; durum
 * geçişi aynıdır, KG bayrağı kapalı gördüğü için normal yolu uygular.
 */
export async function applyFastPathDiffGate(
  ctx: Context,
  taskId: string,
  project: Pick<Project, "repoPath">,
  worktreePath: string,
): Promise<FastPathVerdict | null> {
  const { db } = ctx;
  const task = getTask(db, taskId);
  if (!task?.fastPath) return null;
  let verdict: FastPathVerdict;
  try {
    const base = await defaultBranch(project.repoPath);
    verdict = checkDiff({
      numstat: await diffNumstat(worktreePath, base),
      outputFiles: listFiles(join(worktreePath, OUTPUT_DIR)).length,
      limitApprovals: countApprovals(db, taskId, "sinir"),
      isSelf: isSelfProject(project, ctx.selfRoot),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    verdict = { ok: false, reason: "denetim", detail: detail.slice(0, 200) };
  }
  if (verdict.ok) {
    logEvent(db, taskId, "not", `Fast path: diff within limits — ${verdict.note}`, {
      role: "coordinator",
    });
  } else {
    const reason = exitReasonText(verdict);
    patchTask(db, taskId, { fastPath: false, fastPathExitReason: reason });
    logEvent(db, taskId, "not", `Left the fast path: ${reason}; running the normal quality check`, {
      role: "coordinator",
    });
  }
  return verdict;
}

function planText(steps: PlanStep[], completed: number[]): string {
  return steps
    .map(
      (s) =>
        `${completed.includes(s.step) ? "[x]" : "[ ]"} ${s.step}. [${s.role}] ${s.description} (~${s.estimatedMinutes} min)`,
    )
    .join("\n");
}

function priorResults(progress: TaskProgress): string {
  if (progress.stepResults.length === 0) return "(none yet)";
  return progress.stepResults
    .map(
      (r) =>
        `Step ${r.step}: ${r.summary}${r.filesChanged.length ? `\n  Files: ${r.filesChanged.join(", ")}` : ""}`,
    )
    .join("\n\n");
}

export interface TaskHeader {
  title: string;
  projectName: string;
  size: string;
  request: string;
  summary: string;
  branch: string;
  worktreePath: string;
  /** Projenin ana klasörü: Git dışı büyük dosyalar burada, salt okunur. */
  repoPath: string;
}

export function taskHeaderText(h: TaskHeader): string {
  return [
    "## Task",
    `Title: ${h.title}`,
    `Project: ${h.projectName}`,
    `Size: ${h.size}`,
    `Summary: ${h.summary}`,
    "",
    "### The Director's request",
    h.request,
    "",
    `### Working directory`,
    `${h.worktreePath} (git branch: ${h.branch}). Work only here; do not push and do not touch the main branch.`,
    `Save files meant for the Director (presentations, PDF, Word, Excel, images) to ${join(h.worktreePath, OUTPUT_DIR)}; they get a download link on delivery.`,
    `The project's main folder ${h.repoPath} is read-only: large files kept outside Git (SolidWorks, STL, etc.) exist only there; you can read them with Read/Glob/Grep or ls/cat/find, but you cannot write there or cd into it.`,
  ].join("\n");
}

/** Tek oturumun ilk istemi: plan yapılacaklar listesi olarak verilir, ajan baştan sona yürütür. */
export function sessionPrompt(
  h: TaskHeader,
  steps: PlanStep[],
  progress: TaskProgress,
  memory: string,
  directives: string,
): string {
  return [
    taskHeaderText(h),
    ...(directives ? ["", directives] : []),
    "",
    "## Plan (to-do list)",
    planText(steps, progress.completedSteps),
    ...(progress.stepResults.length > 0
      ? ["", "## Summaries of completed steps", priorResults(progress)]
      : []),
    "",
    "## Project memory (relevant sections)",
    memory,
    "",
    "## How you work",
    "- Do the unchecked ([ ]) steps in order, start to finish, in this single session. Context is kept between steps; do not re-read files you already read.",
    "- As soon as each step is done, call the `adim_tamamla` tool (step number, short summary, changed files); progress shows live on the Director's screen. If a step turns out to be unnecessary, still mark it and say why.",
    "- The step's role is written in [..]; do that step from that role's point of view.",
    "- When all steps are done, give the structured output: summary is a summary of the whole job (in the language the Director writes in), filesChanged lists all changed files.",
  ].join("\n");
}

/** Kesilen oturum sürdürülürken verilen istem (duraklatma, talimat, kota, yeniden başlatma). */
export function resumePrompt(
  steps: PlanStep[],
  progress: TaskProgress,
  directives: string,
): string {
  return [
    "The session was interrupted and is now being resumed. Current to-do list:",
    planText(steps, progress.completedSteps),
    ...(directives
      ? ["", directives, "(Continue while taking the Director's instructions into account.)"]
      : []),
    "",
    "Continue from the remaining steps; check any half-finished work and complete it. Call `adim_tamamla` after each step and give the structured output when all are done.",
  ].join("\n");
}

function fixPrompt(
  h: TaskHeader,
  steps: PlanStep[],
  progress: TaskProgress,
  memory: string,
  directives: string,
): string {
  const issues = progress.qaIssues
    .map(
      (i, n) =>
        `${n + 1}. [${i.severity}] ${i.description}${i.file ? ` (${i.file})` : ""}${i.fix ? `\n   Suggestion: ${i.fix}` : ""}`,
    )
    .join("\n");
  return [
    taskHeaderText(h),
    ...(directives ? ["", directives] : []),
    "",
    "## Plan (completed)",
    planText(steps, progress.completedSteps),
    "",
    "## Step summaries",
    priorResults(progress),
    "",
    progress.qaRound > 0
      ? `## Quality check findings (round ${progress.qaRound})`
      : "## The Director's revision request",
    issues,
    "",
    "## Project memory (relevant sections)",
    memory,
    "",
    "In this round fix only the findings above; do not widen the scope. When done, give the structured output.",
  ].join("\n");
}

/** Görev `yurutme` durumundadır. Bitince `kalite_kontrol`e geçirir. */
export async function executeTask(
  ctx: Context,
  initial: Task,
  abort: AbortController,
): Promise<void> {
  const { db, env } = ctx;
  let task = getTask(db, initial.id) ?? initial;
  const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  if (!project) throw new Error(`Project not found for the task: ${task.projectId}`);
  if (!task.plan || task.plan.length === 0) throw new BlockedError("The task has no plan");
  if (!task.title) throw new BlockedError("The task has no title");
  expireStaleLimitApprovals(db, task.id);

  const wt = await createWorktree({
    repoPath: project.repoPath,
    worktreeDir: env.WORKTREE_DIR,
    taskId: task.id,
    title: task.title,
  });
  if (task.branch !== wt.branch || task.worktreePath !== wt.path) {
    patchTask(db, task.id, { branch: wt.branch, worktreePath: wt.path });
    logEvent(db, task.id, "eylem", `Worktree ready: ${wt.branch}`, { role: "coordinator" });
  }

  const progress: TaskProgress = task.progress ?? emptyProgress();
  const memory = memoryForPlanning(project.repoPath);
  const header: TaskHeader = {
    title: task.title,
    projectName: project.name,
    size: task.size ?? "?",
    request: task.requestText,
    summary: task.summary ?? "",
    branch: wt.branch,
    worktreePath: wt.path,
    repoPath: project.repoPath,
  };
  const steps = task.plan;
  const save = () => patchTask(db, task.id, { progress });

  const setStep = (role: RoleCode, label: string) =>
    setRoleStatus(db, role, "calisiyor", { taskId: task.id, currentStep: label });

  /** Plan adımının bitişini kaydeder (`adim_tamamla`); ilerleme ve olay akışı canlı güncellenir. */
  const onStepDone =
    (role: RoleCode) =>
    (done: StepDone): string | null => {
      if (!steps.some((s) => s.step === done.step))
        return `There is no step ${done.step} in the plan.`;
      if (progress.completedSteps.includes(done.step)) return null;
      progress.completedSteps.push(done.step);
      progress.stepResults.push({
        step: done.step,
        summary: done.summary,
        filesChanged: done.filesChanged,
      });
      save();
      logEvent(db, task.id, "log", `Step ${done.step} completed: ${done.summary.slice(0, 300)}`, {
        role,
        data: { filesChanged: done.filesChanged },
      });
      const next = steps.find((s) => !progress.completedSteps.includes(s.step));
      if (next) {
        logEvent(
          db,
          task.id,
          "eylem",
          `Step ${next.step}/${steps.length} started: ${next.description.slice(0, 120)}`,
          { role },
        );
        setStep(role, `Step ${next.step}: ${next.description.slice(0, 80)}`);
      }
      return null;
    };

  /**
   * Ajan oturumu. Kayıtlı oturum varsa sürdürülür; sürdürülemezse (oturum kaybı vb.) bir kez
   * yeni oturum açılır. Kota hatası ve Direktör'ün durdurması aynen yukarı iletilir.
   */
  const runSession = async (
    role: RoleCode,
    prompts: { fresh: () => string; resumed: () => string },
    stepLabel: string,
    maxTurns: number,
    trackSteps: boolean,
  ) => {
    const tools = createWorkspaceTools(
      { db, taskId: task.id, role, ...(trackSteps ? { onStepDone: onStepDone(role) } : {}) },
      trackSteps ? ["adim_bildir", "adim_tamamla", "hafiza_oner"] : ["adim_bildir", "hafiza_oner"],
    );
    setStep(role, stepLabel);
    const fast = task.fastPath;
    // Günlük (hızlı yol) işler Operasyon Asistanı modeliyle, diğerleri rolün modeliyle.
    const model = modelFor(fast ? "operations_assistant" : role, env);
    const call = (resume: string | null) =>
      runStructured({
        systemPrompt: fast
          ? `${workerSystemPrompt(role, wt.path)}\n\n${loadPrompt("fast_worker")}`
          : workerSystemPrompt(role, wt.path),
        prompt: resume ? prompts.resumed() : prompts.fresh(),
        schema: stepResultSchema,
        cwd: wt.path,
        model,
        // Hafif model derin akıl yürütme ayarı almaz.
        ...(model === MODEL_IDS.haiku ? {} : { effort: WORKER_EFFORT }),
        extraEnv: documentToolEnv(),
        builtinTools: roleTools(role),
        mcpServers: tools.servers,
        allowedTools: tools.allowedTools,
        // Salt okunur: projenin ana klasörü ve Direktör'ün sohbete yüklediği ekler.
        permissionGate: createPermissionGate(ctx, task, role, wt.path, [
          project.repoPath,
          uploadsDir(env.DB_PATH),
        ]),
        maxTurns,
        abortController: abort,
        persistSession: true,
        ...(resume ? { resume } : {}),
        onSession: (id) => {
          if (progress.sessionId !== id) {
            progress.sessionId = id;
            save();
          }
        },
        onEvent: (e) =>
          logEvent(db, task.id, e.kind, e.message, { role, ...(e.data ? { data: e.data } : {}) }),
      });
    try {
      const previous = progress.sessionId ?? null;
      let result: Awaited<ReturnType<typeof call>>;
      if (previous) {
        logEvent(db, task.id, "eylem", "Resuming agent session", { role: "coordinator" });
        try {
          result = await call(previous);
        } catch (error) {
          if (abort.signal.aborted || error instanceof QuotaExceededError) throw error;
          const detail = error instanceof Error ? error.message : String(error);
          logEvent(
            db,
            task.id,
            "not",
            `Could not resume the session (${detail.slice(0, 160)}); starting a new one`,
            { role: "coordinator" },
          );
          progress.sessionId = null;
          save();
          result = await call(null);
        }
      } else {
        result = await call(null);
      }
      recordUsage(ctx, task.id, result, stepLabel);
      return result.output;
    } finally {
      setRoleStatus(db, role, "bosta");
    }
  };

  if (progress.qaIssues.length > 0 && !progress.fixDone) {
    logEvent(db, task.id, "eylem", `Fix round started (${progress.qaIssues.length} findings)`, {
      role: "coordinator",
    });
    // Düzeltme, yürütme oturumunun bağlamında sürer (varsa); yoksa tam istemle yeni oturum.
    const fix = () => fixPrompt(header, steps, progress, memory, directivesText(db, task.id));
    const out = await runSession(
      "software_engineer",
      { fresh: fix, resumed: fix },
      progress.qaRound > 0 ? "Fixing QA findings" : "Applying the revision request",
      task.fastPath ? FAST_WORKER_MAX_TURNS : WORKER_MAX_TURNS,
      false,
    );
    if (out.blockedReason) throw new BlockedError(out.blockedReason);
    progress.stepResults.push({
      step: 0,
      summary: `${progress.qaRound > 0 ? `Fix round ${progress.qaRound}` : "Revision"}: ${out.summary}`,
      filesChanged: out.filesChanged,
      decisions: out.decisions,
    });
    progress.fixDone = true;
    save();
    logEvent(db, task.id, "log", `Fix completed: ${out.summary.slice(0, 300)}`, {
      role: "software_engineer",
    });
  } else {
    const remaining = steps.filter((s) => !progress.completedSteps.includes(s.step));
    if (remaining.length > 0 && !abort.signal.aborted) {
      const role = sessionRole(remaining);
      for (const s of remaining) {
        if (resolveWorkerRole(s.role) !== s.role) {
          logEvent(
            db,
            task.id,
            "not",
            `The role for step ${s.step} (${s.role}) is not active in Phase 1; ${role} does the step`,
            { role: "coordinator" },
          );
        }
      }
      const first = remaining[0]!;
      logEvent(
        db,
        task.id,
        "eylem",
        `Step ${first.step}/${steps.length} started: ${first.description.slice(0, 120)}`,
        { role },
      );
      const out = await runSession(
        role,
        {
          fresh: () =>
            sessionPrompt(
              header,
              steps,
              progress,
              memory,
              [directivesText(db, task.id), preferenceNotesForTeam(db)]
                .filter(Boolean)
                .join("\n\n"),
            ),
          resumed: () => resumePrompt(steps, progress, directivesText(db, task.id)),
        },
        `Step ${first.step}: ${first.description.slice(0, 80)}`,
        sessionMaxTurns(remaining.length, task.fastPath),
        true,
      );
      if (out.blockedReason) throw new BlockedError(out.blockedReason);

      // Ajan işaretlemeyi unuttuysa: oturum başarıyla bittiği için kalan adımlar tamamlanmış sayılır.
      const missing = steps.filter((s) => !progress.completedSteps.includes(s.step));
      if (missing.length > 0) {
        progress.completedSteps.push(...missing.map((s) => s.step));
        logEvent(
          db,
          task.id,
          "not",
          `${missing.length} steps were not marked separately; the session result counts for them too`,
          { role: "coordinator" },
        );
      }
      progress.stepResults.push({
        step: missing.at(-1)?.step ?? steps.at(-1)?.step ?? 0,
        summary: `Overall result: ${out.summary}`,
        filesChanged: out.filesChanged,
        decisions: out.decisions,
      });
      save();
      logEvent(db, task.id, "log", `Execution session finished: ${out.summary.slice(0, 300)}`, {
        role,
        data: {
          filesChanged: out.filesChanged,
          verification: out.verification,
          openItems: out.openItems,
        },
      });
      if (out.openItems.length > 0) {
        logEvent(db, task.id, "not", `Open items: ${out.openItems.join("; ").slice(0, 500)}`, {
          role,
        });
      }
    }
  }

  if (abort.signal.aborted) return;
  // Yarım kalan birleştirme (ana dalla çakışma) işaretleriyle commit'lenmez.
  const unresolved = (await git(["diff", "--name-only", "--diff-filter=U"], wt.path)).trim();
  if (unresolved) {
    throw new BlockedError(`Unresolved merge conflict: ${unresolved.split(/\r?\n/).join(", ")}`);
  }
  const committed = await commitAll(wt.path, `ws: ${task.title}`);
  if (committed)
    logEvent(db, task.id, "eylem", "Changes committed on the task branch", {
      role: "coordinator",
    });

  // Her yürütme/düzeltme bitişinde yeniden denetlenir: kapsam büyüdüyse hızlı yoldan çıkılır.
  await applyFastPathDiffGate(ctx, task.id, project, wt.path);

  task = getTask(db, task.id) ?? task;
  if (task.status === "yurutme") {
    transitionTask(db, task, "kalite_kontrol", {
      role: "coordinator",
      message: "Execution finished, moving to quality check",
    });
  }
}
