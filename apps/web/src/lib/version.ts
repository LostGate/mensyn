// Sürüm bilgisi (PLAN bölüm 10 altyapısı): paket sürümü + çalışan commit. Süreç başına bir kez okunur.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface VersionInfo {
  version: string;
  commit: string | null;
  tag: string | null;
}

let cached: VersionInfo | null = null;

function repoRoot(): string {
  // npm -w ile çalışırken cwd apps/web'dir.
  return resolve(process.cwd(), "../..");
}

function git(args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd: repoRoot(),
      windowsHide: true,
      timeout: 3000,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

// git çalışmazsa (yük altında zaman aşımı, PATH) commit doğrudan .git'ten okunur. Sürüm klasörü
// düzeninde system bir worktree'dir: .git dosyası "gitdir: …" der, HEAD ayrık commit SHA'sıdır.
function headFromGitDir(): string | null {
  try {
    const dotGit = resolve(repoRoot(), ".git");
    let gitDir = dotGit;
    try {
      const text = readFileSync(dotGit, "utf8").trim();
      if (text.startsWith("gitdir:")) gitDir = resolve(repoRoot(), text.slice(7).trim());
    } catch {
      // .git bir klasör: olduğu gibi kullanılır
    }
    const head = readFileSync(resolve(gitDir, "HEAD"), "utf8").trim();
    if (/^[0-9a-f]{40}$/.test(head)) return head.slice(0, 8);
    const ref = /^ref:\s*(\S+)$/.exec(head)?.[1];
    if (!ref) return null;
    const value = readFileSync(resolve(gitDir, ref), "utf8").trim();
    return /^[0-9a-f]{40}$/.test(value) ? value.slice(0, 8) : null;
  } catch {
    return null;
  }
}

export function versionInfo(): VersionInfo {
  // Commit okunamadıysa önbelleğe alınmaz: geçici bir git hatası sağlık kontrolünü süreç ömrü boyunca
  // "commit yok" bırakıp sürüm güncellemesini geri aldırmasın.
  if (cached?.commit) return cached;
  let version = "0.0.0";
  try {
    version = (
      JSON.parse(readFileSync(resolve(repoRoot(), "package.json"), "utf8")) as { version: string }
    ).version;
  } catch {
    // paket dosyası okunamazsa varsayılan
  }
  cached = {
    version,
    commit: git(["rev-parse", "--short", "HEAD"]) ?? headFromGitDir(),
    tag: git(["describe", "--tags", "--exact-match", "HEAD"]),
  };
  return cached;
}
