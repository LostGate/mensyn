// Teslim (PLAN 9.4 adım 7): özet, değişiklik istatistiği ve hafıza diff'i → `teslim` onayı.
// Workspace kendi deposunu değiştiriyorsa ve korumalı çekirdeğe dokunuluyorsa onay `kritik` olur
// (PLAN bölüm 10). Deneme ortamı sonucu da önizlemelere eklenir.
import { eq } from "drizzle-orm";
import { isMemoryPath } from "@workspace/shared/yerlesim";
import { approvals, projects, type Task } from "@workspace/db";
import {
  directorSummarySchema,
  modelFor,
  trustBand,
  type DirectorSummary,
} from "@workspace/shared";
import { readPreferences } from "../prefs";
import { runStructured } from "../claude/client";
import { protectedChanges } from "../core/protected";
import { createApproval, logEvent, transitionTask } from "../db/tasks";
import { changedFiles, defaultBranch, diffStat } from "../git/worktree";
import { prepareMemory } from "../memory-write";
import { collectOutputs, outputsRoot } from "../outputs";
import { recordUsage } from "./clarify";
import type { Context } from "./context";
import { isSelfProject } from "./self";
import type { StagingResult } from "./staging";
import { address } from "@workspace/shared";

export const AUTO_DELIVERY_NOTE = "Auto-delivery: quality check passed";

/** Görev `teslim` durumundadır; onay kaydı oluşturup `karar`a geçirir. */
export async function deliverTask(
  ctx: Context,
  task: Task,
  staging: StagingResult | null = null,
): Promise<void> {
  const { db } = ctx;
  const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  if (!project || !task.worktreePath) throw new Error("Delivery needs a project and a worktree");

  const memory = await prepareMemory(db, task, project.repoPath, "teslim");
  for (const s of memory.skipped) {
    logEvent(db, task.id, "not", `Memory suggestion could not be applied: ${s}`, {
      role: "coordinator",
    });
  }

  const base = await defaultBranch(project.repoPath);
  const stat = await diffStat(task.worktreePath, base);
  const files = (await changedFiles(task.worktreePath, base)).filter((f) => !isMemoryPath(f));
  const progress = task.progress;
  const openItems = (progress?.stepResults ?? []).length;

  // Direktör'e verilecek dosyalar (.ciktilar/) kalıcı klasöre kopyalanır; indirme bağlantısı olur.
  const outputs = collectOutputs(task.worktreePath, outputsRoot(ctx.env.DB_PATH), task.id);
  if (outputs.length > 0) {
    logEvent(db, task.id, "eylem", `Delivery files ready: ${outputs.map((f) => f.ad).join(", ")}`, {
      role: "coordinator",
    });
  }

  const guarded = isSelfProject(project, ctx.selfRoot) ? protectedChanges(files) : [];
  const kind = guarded.length > 0 ? "kritik" : "teslim";

  // Direktör için düz özet (teknik ayrıntısız). Ekibin adım özetleri arayüzde "Ayrıntılar"da kalır.
  const director = await directorSummary(ctx, task, {
    stepSummaries: (progress?.stepResults ?? []).map((r) => r.summary),
    files,
    outputs: outputs.map((f) => f.ad),
  });
  const directorText = [director.ozet, ...director.maddeler.map((m) => `• ${m}`)].join("\n");

  const summary = [
    task.title || "",
    ...(guarded.length > 0
      ? ["", `Protected core is changing (${guarded.length} files): ${guarded.join(", ")}`]
      : []),
    "",
    directorText,
    "",
    `Changed files: ${files.length}${outputs.length ? ` · delivery files: ${outputs.length}` : ""}${memory.diff ? " · memory changes present" : ""}`,
  ]
    .join("\n")
    .trim();

  const approvalId = createApproval(db, task.id, kind, summary, {
    previews: [
      ...(outputs.length > 0
        ? [{ type: "dosyalar", files: outputs.map((f) => ({ name: f.ad, size: f.boyut })) }]
        : []),
      { type: "diff", stat, files, branch: task.branch, base },
      { type: "adimlar", count: openItems },
      ...(guarded.length > 0 ? [{ type: "korumali", files: guarded }] : []),
      ...(staging ? [{ type: "deneme", ...staging }] : []),
    ],
    ...(memory.diff ? { memoryDiff: memory.diff } : {}),
  });
  if (guarded.length > 0) {
    logEvent(db, task.id, "not", `Protected core is being touched; critical approval requested`, {
      role: "coordinator",
      data: { files: guarded },
    });
  }
  // Otomatik teslim (Direktör kararı, 2026-09-26): KG'den (ve varsa deneme ortamından) geçen iş
  // onay beklemeden birleşir; sohbete bildirim ve "Geri al" düğmesi düşer. Korumalı çekirdeğe
  // dokunan `kritik` teslimler her zaman Direktör'e gelir.
  // Birleştirme çakışması çözülmüş iş otomatik birleşmez: Direktör'e gelir.
  const conflicted = (task.progress?.mergeConflicts ?? 0) > 0;
  // Direktör güveni düşük ayarladıysa hiçbir teslim otomatik birleşmez.
  const lowTrust = trustBand(readPreferences(db).trust) === "dusuk";
  const auto =
    (ctx.autoDelivery ?? true) &&
    kind === "teslim" &&
    (!staging || staging.ok) &&
    !conflicted &&
    !lowTrust;
  if (auto) {
    db.update(approvals)
      .set({
        status: "onaylandi",
        decisionNote: AUTO_DELIVERY_NOTE,
        decidedAt: new Date().toISOString(),
      })
      .where(eq(approvals.id, approvalId))
      .run();
    logEvent(db, task.id, "not", "Auto-delivery: quality check passed, merging", {
      role: "coordinator",
      data: { approvalId, kind },
    });
  }
  transitionTask(db, task, "karar", {
    role: "coordinator",
    message: auto
      ? "Delivery package ready; auto-delivery"
      : "Delivery package ready, waiting for the Director's decision",
    patch: { resultSummary: directorText.slice(0, 4000) },
  });
}

/**
 * Teslim özetini Direktör'ün diliyle yazdırır: ne yapıldı, bilmesi gereken en fazla 3 nokta.
 * Araçsız, tek turluk kısa çağrı; başarısız olursa ilk adım özetinin ilk cümlesiyle yetinilir.
 */
export async function directorSummary(
  ctx: Context,
  task: Task,
  input: { stepSummaries: string[]; files: string[]; outputs: string[] },
): Promise<DirectorSummary> {
  const fallback = (): DirectorSummary => {
    const first = input.stepSummaries.at(-1) ?? input.stepSummaries[0] ?? task.title ?? "";
    return {
      ozet: first
        .replace(/\s+/g, " ")
        .split(/(?<=[.!?])\s/)[0]!
        .slice(0, 320),
      maddeler: [],
    };
  };
  if (input.stepSummaries.length === 0 || ctx.directorSummary === false) return fallback();
  try {
    const result = await runStructured({
      systemPrompt:
        "You are the Mensyn Coordinator. You explain a piece of work the team has finished to the Director (" +
        address() +
        ") in two sentences. No technical language: do not mention file paths, commits, branches, libraries, commands or step numbers. 'ozet': what was done and the outcome, at most two short sentences. 'maddeler': at most 3 points the Director should know (unverified information, something skipped, a suggested next step); empty if none. Plain language, written in the Director's language.",
      prompt: [
        `Task: ${task.title}`,
        `Request: ${task.requestText.slice(0, 800)}`,
        "",
        "Team step summaries:",
        ...input.stepSummaries.map((s, i) => `${i + 1}. ${s.slice(0, 1200)}`),
        "",
        input.outputs.length ? `Files given to the Director: ${input.outputs.join(", ")}` : "",
        input.files.length ? `Number of changed files in the repo: ${input.files.length}` : "",
      ].join("\n"),
      schema: directorSummarySchema,
      cwd: task.worktreePath ?? process.cwd(),
      model: modelFor("coordinator", ctx.env),
      maxTurns: 2,
    });
    recordUsage(ctx, task.id, result, "delivery summary");
    return result.output;
  } catch (error) {
    ctx.log.warn(
      { err: error, taskId: task.id },
      "could not write delivery summary; using step summary",
    );
    return fallback();
  }
}
