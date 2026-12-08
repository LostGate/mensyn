// Çalışan penceresinin "Dal" bölümü (2026-12-07): <kök>\.worktrees\<rol>\ altındaki worktree'lerden
// şimdiki işin deposu (proje adıyla eşleşen), yoksa en son kullanılanı (HEAD reflog'unun son kaydı).
// Dal, son commit (kısa hash, konu, an), main'den ileride commit ve commit'lenmemiş dosya sayısı.
// 10 sn önbellekli; git ya da worktree yoksa null (pencere bölümü gizler, uydurmaz).
import { execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { placeResolve } from "@workspace/shared/yerlesim";

const run = promisify(execFile);
const CACHE_MS = 10_000;
const SEP = "\x1f";

export interface WorkerBranch {
  repo: string;
  branch: string;
  commit: { hash: string; subject: string; time: number } | null;
  /** main'de olmayan commit sayısı (main yoksa 0). */
  ahead: number;
  /** Commit'lenmemiş dosya sayısı. */
  dirty: number;
  /** main'e göre eklenen/silinen satır (commit'li + çalışma ağacı); main yoksa null. */
  lines: { added: number; removed: number } | null;
}

/** `git diff --shortstat` çıktısı → eklenen/silinen satır (saf); değişiklik yoksa 0/0. */
export function parseShortstat(out: string): { added: number; removed: number } {
  const added = Number(out.match(/(\d+) insertions?\(\+\)/)?.[1] ?? 0);
  const removed = Number(out.match(/(\d+) deletions?\(-\)/)?.[1] ?? 0);
  return { added, removed };
}

/** `git log -1 --format=%h%x1f%s%x1f%ct` çıktısı → commit (saf). */
export function parseCommit(out: string): WorkerBranch["commit"] {
  const [hash, subject, ct] = out.trim().split(SEP);
  const time = Number(ct) * 1000;
  if (!hash || !Number.isFinite(time) || time <= 0) return null;
  return { hash, subject: subject ?? "", time };
}

/**
 * Hangi worktree (saf): adı şimdiki işin projesiyle eşleşen; yoksa en son kullanılan (reflog anı).
 * "sistem" eski adıyla "system" aynı sayılır.
 */
export function pickWorktree(
  list: readonly { repo: string; used: number }[],
  project?: string | null,
): string | null {
  const norm = (s: string) => {
    const l = s.toLowerCase();
    return l === "sistem" || l === "workspace" ? "system" : l;
  };
  if (project) {
    const hit = list.find((w) => norm(w.repo) === norm(project));
    if (hit) return hit.repo;
  }
  const latest = [...list].sort((a, b) => b.used - a.used)[0];
  return latest?.repo ?? null;
}

async function git(cwd: string, args: string[]): Promise<string | null> {
  try {
    const r = await run("git", args, { cwd, windowsHide: true, timeout: 5_000 });
    return r.stdout.toString();
  } catch {
    return null;
  }
}

const cache = new Map<string, { time: number; value: Promise<WorkerBranch | null> }>();

export function workerBranch(
  root: string,
  role: string,
  project?: string | null,
  now = Date.now(),
): Promise<WorkerBranch | null> {
  const key = `${role}|${project ?? ""}`;
  const hit = cache.get(key);
  if (hit && now - hit.time < CACHE_MS) return hit.value;
  const value = compute(root, role, project);
  cache.set(key, { time: now, value });
  return value;
}

async function compute(
  root: string,
  role: string,
  project?: string | null,
): Promise<WorkerBranch | null> {
  const base = join(placeResolve(root, ".calisma"), role);
  if (!existsSync(base)) return null;
  const dirs = readdirSync(base).filter((d) => {
    const p = join(base, d);
    return statSync(p).isDirectory() && existsSync(join(p, ".git"));
  });
  const used = await Promise.all(
    dirs.map(async (repo) => {
      const out = await git(join(base, repo), ["log", "-g", "-1", "--format=%ct", "HEAD"]);
      return { repo, used: Number(out?.trim()) || 0 };
    }),
  );
  const repo = pickWorktree(used, project);
  if (!repo) return null;
  const cwd = join(base, repo);
  // Satır sayısı dalın main'den ayrıldığı yerden (main sonra ilerlediyse onun işi sayılmaz).
  const stats = async () => {
    const forkPoint = (await git(cwd, ["merge-base", "main", "HEAD"]))?.trim();
    return forkPoint ? git(cwd, ["diff", "--shortstat", forkPoint]) : null;
  };
  const [branch, log, status, ahead, stat] = await Promise.all([
    git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(cwd, ["log", "-1", `--format=%h${SEP}%s${SEP}%ct`]),
    git(cwd, ["status", "--porcelain"]),
    git(cwd, ["rev-list", "--count", "main..HEAD"]),
    stats(),
  ]);
  if (!branch) return null;
  return {
    repo,
    branch: branch.trim(),
    commit: log ? parseCommit(log) : null,
    ahead: Number(ahead?.trim()) || 0,
    dirty: status ? status.split(/\r?\n/).filter(Boolean).length : 0,
    lines: stat === null ? null : parseShortstat(stat),
  };
}
