// Rolün worktree'leri ve commit'lenmemiş değişiklikleri (ekip sifirla ve otomatik sıfırlama ortak).
import { execFileSync } from "node:child_process";
import { MEMORY_FILES, memoryPathspecs } from "@workspace/shared/yerlesim";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { OLD_ROLES } from "@workspace/shared";
import { workRoot } from "../work";

/** Rolün worktree klasörleri (eski uzman adlı klasörler dahil). */
export function roleWorks(root: string, role: string): string[] {
  const names = [
    role,
    ...Object.entries(OLD_ROLES)
      .filter(([, y]) => y === role)
      .map(([e]) => e),
  ];
  return names
    .map((a) => join(workRoot(root), a))
    .filter((d) => existsSync(d))
    .flatMap((d) => readdirSync(d).map((name) => join(d, name)));
}

/** Rolün worktree'lerinde commit'lenmemiş değişiklik: "klasör (N dosya)" listesi. */
export function dirtyWorks(root: string, role: string): string[] {
  const out: string[] = [];
  for (const path of roleWorks(root, role)) {
    try {
      const st = execFileSync("git", ["status", "--porcelain"], {
        cwd: path,
        windowsHide: true,
        timeout: 10_000,
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .split(/\r?\n/)
        .filter(Boolean);
      if (st.length) out.push(`${path} (${st.length} file${st.length === 1 ? "" : "s"})`);
    } catch {
      // git deposu değil
    }
  }
  return out;
}

/** Rolün worktree'lerinde main'e girmemiş commit'ler: "dal (N commit)" listesi. */
export function submitNotDoneWorks(root: string, role: string): string[] {
  const out: string[] = [];
  const git = (cwd: string, args: string[]) =>
    execFileSync("git", args, {
      cwd,
      windowsHide: true,
      timeout: 10_000,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  for (const path of roleWorks(root, role)) {
    try {
      const n = Number(git(path, ["rev-list", "--count", "main..HEAD"]));
      if (n > 0)
        out.push(
          `${git(path, ["rev-parse", "--abbrev-ref", "HEAD"])} (${n} commit${n === 1 ? "" : "s"})`,
        );
    } catch {
      // git deposu değil ya da main yok
    }
  }
  return out;
}

/**
 * Devir notu (is-degisimi.ts): `sinceMs`'ten sonra rolün bir worktree'sinde `.memory/status.md`'ye
 * commit atıldı mı ya da dosya commit'lenmeden değişti mi? Worktree yoksa false; hiçbiri git ile
 * okunamadıysa null. git zamanı saniyedir: 1 sn pay bırakılır.
 */
export function isHandoverNoteWritten(root: string, role: string, sinceMs: number): boolean | null {
  const paths = roleWorks(root, role);
  if (!paths.length) return false;
  const threshold = Math.floor(sinceMs / 1000) - 1;
  let read = false;
  for (const path of paths) {
    const git = (args: string[]) =>
      execFileSync("git", args, {
        cwd: path,
        windowsHide: true,
        timeout: 10_000,
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim();
    try {
      const t = Number(
        git(["log", "-1", "--format=%ct", "HEAD", "--", ...memoryPathspecs(MEMORY_FILES.status)]),
      );
      read = true;
      if (t >= threshold) return true;
      if (git(["status", "--porcelain", "--", ...memoryPathspecs(MEMORY_FILES.status)]))
        return true;
    } catch {
      // git deposu değil
    }
  }
  return read ? false : null;
}
