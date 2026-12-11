// Teslim edilmeden bitmiş görev (2026-12-11 Pixel #244): çalışanın dalı main'e girmiş (PR akışında
// birleşti, oturum sıfırlandı ya da iş teslim yazılmadan bitti) ama defterde görev hâlâ açık. Bayat iş
// bekçisi boştaki sahibin açık görevine bakarken dalı denetler; girmişse 15 dk boşta bildirimi yerine
// "bitmiş görünüyor, kapat?" der. Yalnız okur: fetch yok, dal ve ref değişmez.
import { execFileSync } from "node:child_process";
import { address, roleLabel, durationText } from "@workspace/shared";
import type { TaskRecord } from "./task-ledger";

export { taskRepoPath } from "./deliverables-check";

/** Dalın son commit'i iş verilmeden bu kadar önce olsa da sayılır (saat kayması, hızlı başlangıç). */
export const COMMIT_SLACK_MS = 60_000;
const BASES = ["main", "origin/main"] as const;

export type Git = (repo: string, args: string[]) => string | null;

/** git komutu; hata (ref yok, ata değil) null. */
export const runGit: Git = (repo, args) => {
  try {
    return execFileSync("git", args, {
      cwd: repo,
      windowsHide: true,
      timeout: 5_000,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
};

export interface MergedBranch {
  /** Bulunan dal ("calisan1/yasam-dongusu" ya da "origin/calisan1/yasam-dongusu"). */
  branch: string;
  /** Dalı içeren taban ("main" / "origin/main") ve onun kısa sha'sı. */
  base: string;
  sha: string;
}

/**
 * Görevin dalı (`<rol>/<konu>`) main'e girmiş mi. Dalın son commit'i görev verildikten sonra olmalı
 * (eski, aynı adlı dal sayılmaz). Yerel dal yoksa origin'deki kopyası denenir.
 */
export function mergedBranch(
  repoPath: string,
  task: Pick<TaskRecord, "role" | "topic" | "givenAt">,
  git: Git = runGit,
): MergedBranch | null {
  if (!task.topic) return null;
  const name = `${task.role}/${task.topic}`;
  for (const branch of [name, `origin/${name}`]) {
    const ref = branch.startsWith("origin/") ? `refs/remotes/${branch}` : `refs/heads/${branch}`;
    const tip = git(repoPath, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]);
    if (!tip) continue;
    const time = Number(git(repoPath, ["log", "-1", "--format=%ct", tip])) * 1000;
    if (!Number.isFinite(time) || time < task.givenAt - COMMIT_SLACK_MS) continue;
    for (const base of BASES) {
      const sha = git(repoPath, ["rev-parse", "--short", "--verify", "-q", `${base}^{commit}`]);
      if (!sha) continue;
      // --is-ancestor çıkışı 0 ise boş çıktı döner; ata değilse hata (null).
      if (git(repoPath, ["merge-base", "--is-ancestor", tip, base]) !== null)
        return { branch, base, sha };
    }
  }
  return null;
}

export function mergedNotification(task: TaskRecord, m: MergedBranch, idleMs: number): string {
  const topic = task.title ?? task.topic;
  return (
    `[#${task.no}] ${roleLabel(task.role)}${topic ? ` · ${topic}` : ""}: looks finished but was never submitted — ` +
    `branch ${m.branch} is already in ${m.base} (${m.sha}); owner idle for ${durationText(idleMs)}. ` +
    `Close it? Ask ${address()} first, then: task close ${task.no} "<reason>".`
  );
}
