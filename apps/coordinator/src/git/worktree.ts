// Görev başına git dalı + worktree (PLAN bölüm 4, "Git ile onay eşlemesi").
// Dal: ws/<gorev-id-kisa>-<kisa-ad>, worktree: <WORKTREE_DIR>/<gorev-id>.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface WorktreeInfo {
  branch: string;
  path: string;
}

export async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

/** Türkçe karakterleri sadeleştirip dal adına uygun kısa ad üretir. */
export function slugify(input: string, maxLength = 32): string {
  const map: Record<string, string> = {
    ç: "c",
    ğ: "g",
    ı: "i",
    ö: "o",
    ş: "s",
    ü: "u",
    Ç: "c",
    Ğ: "g",
    İ: "i",
    Ö: "o",
    Ş: "s",
    Ü: "u",
  };
  const ascii = input
    .split("")
    .map((ch) => map[ch] ?? ch)
    .join("")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii.slice(0, maxLength).replace(/-+$/g, "") || "task";
}

export function branchNameFor(taskId: string, title: string): string {
  return `ws/${taskId.slice(0, 8)}-${slugify(title)}`;
}

export async function defaultBranch(repoPath: string): Promise<string> {
  try {
    const ref = await git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], repoPath);
    return ref.replace(/^origin\//, "");
  } catch {
    const current = await git(["rev-parse", "--abbrev-ref", "HEAD"], repoPath);
    return current === "HEAD" ? "main" : current;
  }
}

export interface CreateWorktreeOptions {
  repoPath: string;
  worktreeDir: string;
  taskId: string;
  title: string;
  /** Dalın çıkacağı taban; verilmezse deponun varsayılan dalı. */
  baseBranch?: string;
}

/** Yeni dal ve worktree oluşturur. Aynı görev için tekrar çağrılırsa mevcut olanı döndürür. */
export async function createWorktree(options: CreateWorktreeOptions): Promise<WorktreeInfo> {
  const branch = branchNameFor(options.taskId, options.title);
  const path = join(options.worktreeDir, options.taskId);
  mkdirSync(options.worktreeDir, { recursive: true });

  if (existsSync(path)) {
    return { branch, path };
  }
  const base = options.baseBranch ?? (await defaultBranch(options.repoPath));
  const branches = await git(["branch", "--list", branch], options.repoPath);
  if (branches.trim()) {
    await git(["worktree", "add", path, branch], options.repoPath);
  } else {
    await git(["worktree", "add", "-b", branch, path, base], options.repoPath);
  }
  return { branch, path };
}

export interface RemoveWorktreeOptions {
  repoPath: string;
  worktreePath: string;
  branch?: string;
  /** Dalı da sil (red/iptal). Onaylanıp birleştirilen dallar için de kullanılır. */
  deleteBranch?: boolean;
}

/** Worktree'yi kaldırır; istenirse dalı siler. Worktree Workspace'e ait geçici kopyadır (PLAN 9.4). */
export async function removeWorktree(options: RemoveWorktreeOptions): Promise<void> {
  if (existsSync(options.worktreePath)) {
    try {
      await git(["worktree", "remove", "--force", options.worktreePath], options.repoPath);
    } catch {
      rmSync(options.worktreePath, { recursive: true, force: true });
    }
  }
  await git(["worktree", "prune"], options.repoPath);
  if (options.deleteBranch && options.branch) {
    try {
      await git(["branch", "-D", options.branch], options.repoPath);
    } catch {
      // dal zaten yoksa sorun değil
    }
  }
}

/** `git diff --stat` özeti (teslim paketi için, M4). */
export async function diffStat(worktreePath: string, base: string): Promise<string> {
  return git(["diff", "--stat", `${base}...HEAD`], worktreePath);
}

/**
 * Worktree'deki tüm değişiklikleri commit'ler; değişiklik yoksa false.
 * Yazar kimliği deponun/kullanıcının git ayarından gelir (ajanların commit'leriyle aynı).
 */
/** Git'e girmeyen klasörler: Direktör'e verilecek dosya çıktıları ve çalışma dosyaları. */
export const UNCOMMITTED_DIRS = [".ciktilar", ".ciktilar-calisma"];

export async function commitAll(worktreePath: string, message: string): Promise<boolean> {
  // Projenin .gitignore'u zaten yok sayıyorsa hariç tutma yolu verilmez: git, yok sayılan bir
  // yolu adıyla anmayı hata sayar ("paths are ignored").
  const excludes: string[] = [];
  for (const d of UNCOMMITTED_DIRS) {
    const ignored = await git(["check-ignore", "-q", d], worktreePath).then(
      () => true,
      () => false,
    );
    if (!ignored) excludes.push(`:(exclude)${d}`);
  }
  await git(["add", "-A", "--", ".", ...excludes], worktreePath);
  const staged = await git(["diff", "--cached", "--name-only"], worktreePath);
  if (!staged.trim()) return false;
  await git(["commit", "-q", "-m", message], worktreePath);
  return true;
}

/** Yalnızca verilen yolları commit'ler (ör. `.hafiza`); değişiklik yoksa false. */
export async function commitPaths(cwd: string, paths: string[], message: string): Promise<boolean> {
  await git(["add", "--", ...paths], cwd);
  const staged = await git(["diff", "--cached", "--name-only", "--", ...paths], cwd);
  if (!staged.trim()) return false;
  await git(["commit", "-q", "-m", message, "--", ...paths], cwd);
  return true;
}

/** Tabana göre değişen dosyalar. */
export async function changedFiles(worktreePath: string, base: string): Promise<string[]> {
  const out = await git(["diff", "--name-only", `${base}...HEAD`], worktreePath);
  return out ? out.split("\n").filter(Boolean) : [];
}

export interface NumstatLine {
  file: string;
  /** null = ikili dosya (git "-"). */
  added: number | null;
  deleted: number | null;
}

/** `git diff --numstat` çıktısını ayrıştırır; yeniden adlandırma "a => b" olarak kalır. */
export function parseNumstat(out: string): NumstatLine[] {
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [a = "", d = "", ...rest] = line.split("\t");
      const n = (v: string) => (v === "-" ? null : Number(v));
      return { file: rest.join("\t"), added: n(a), deleted: n(d) };
    });
}

/** Tabana göre satır bazında değişiklik (`.memory/` hariç: hafıza önerileri ayrı yoldan gelir). */
export async function diffNumstat(worktreePath: string, base: string): Promise<NumstatLine[]> {
  const out = await git(
    [
      "diff",
      "--numstat",
      "--no-renames",
      `${base}...HEAD`,
      "--",
      ".",
      ":(exclude).memory",
      ":(exclude).hafiza",
    ],
    worktreePath,
  );
  return parseNumstat(out);
}

/** Tabana göre yeni eklenen dosyalar. */
export async function addedFiles(worktreePath: string, base: string): Promise<string[]> {
  const out = await git(["diff", "--name-only", "--diff-filter=A", `${base}...HEAD`], worktreePath);
  return out ? out.split("\n").filter(Boolean) : [];
}

export async function currentBranch(repoPath: string): Promise<string> {
  return git(["rev-parse", "--abbrev-ref", "HEAD"], repoPath);
}

/** İzlenen dosyalarda commit'lenmemiş değişiklik (izlenmeyen/yoksayılan dosyalar hariç). */
export async function trackedChanges(repoPath: string, paths: string[] = []): Promise<string> {
  return git(
    ["status", "--porcelain", "--untracked-files=no", ...(paths.length ? ["--", ...paths] : [])],
    repoPath,
  );
}

export async function hasRemote(repoPath: string, name = "origin"): Promise<boolean> {
  const remotes = await git(["remote"], repoPath);
  return remotes.split(/\s+/).includes(name);
}

export class MergeConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MergeConflictError";
  }
}

/** Dalı ana depoda `--no-ff` ile birleştirir; çakışmada birleştirmeyi geri alır. */
export async function mergeBranch(
  repoPath: string,
  branch: string,
  message: string,
): Promise<string> {
  try {
    await git(["merge", "--no-ff", "-m", message, branch], repoPath);
  } catch (error) {
    try {
      await git(["merge", "--abort"], repoPath);
    } catch {
      // birleştirme hiç başlamadıysa abort edilecek bir şey yok
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new MergeConflictError(`Merge failed: ${detail.slice(0, 500)}`);
  }
  return git(["rev-parse", "--short", "HEAD"], repoPath);
}
