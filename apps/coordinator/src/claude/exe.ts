// Kurulu Claude Code'u bulur: kullanıcının Anthropic'in yayımladığı hâliyle kurduğu, değiştirilmemiş
// `claude`. CLI arka ucu yalnız bunu çalıştırır; paketle gelen bir kopya kullanılmaz.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** Workspace'in CLI arka ucuyla sınadığı en eski Claude Code sürümü. */
export const MIN_CLAUDE_VERSION = "2.1.325";

export interface InstalledClaude {
  path: string;
  version: string;
}

export class ClaudeNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeNotFoundError";
  }
}

/** "2.1.334 (Claude Code)" → "2.1.334"; tanınmazsa null. */
export function parseClaudeVersion(text: string): string | null {
  return /(\d+\.\d+\.\d+)/.exec(text)?.[1] ?? null;
}

/** a < b → negatif, eşit → 0, a > b → pozitif. */
export function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

interface FindDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  exists?: (path: string) => boolean;
}

/**
 * Aday yollar, öncelik sırasıyla: açık ayar, yerel kurulum (`~/.local/bin`), PATH. Windows'ta npm
 * kurulumunun `claude.cmd` sarmalayıcısı kabuksuz açılamaz; yanındaki gerçek exe kullanılır.
 */
export function findInstalledClaude(deps: FindDeps = {}): string | null {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const exists = deps.exists ?? existsSync;
  const win = platform === "win32";
  const name = win ? "claude.exe" : "claude";

  const explicit = env.WORKSPACE_CLAUDE_EXE;
  if (explicit && exists(explicit)) return explicit;

  const native = join(deps.home ?? homedir(), ".local", "bin", name);
  if (exists(native)) return native;

  const pathValue = env.PATH ?? env.Path ?? "";
  for (const dir of pathValue.split(win ? ";" : ":").filter(Boolean)) {
    const direct = join(dir, name);
    if (exists(direct)) return direct;
    if (win && exists(join(dir, "claude.cmd"))) {
      const npmExe = join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
      if (exists(npmExe)) return npmExe;
    }
  }
  return null;
}

function readVersion(path: string): string | null {
  try {
    const out = execFileSync(path, ["--version"], {
      windowsHide: true,
      timeout: 15_000,
      encoding: "utf8",
      cwd: dirname(path),
    });
    return parseClaudeVersion(out);
  } catch {
    return null;
  }
}

let cached: InstalledClaude | null = null;

/** Kurulu Claude Code; yoksa ya da sınanan en eski sürümden eskiyse anlaşılır hata. */
export function installedClaude(
  deps: FindDeps & { version?: (path: string) => string | null } = {},
): InstalledClaude {
  const injected = Object.keys(deps).length > 0;
  if (cached && !injected) return cached;
  const path = findInstalledClaude(deps);
  if (!path) {
    throw new ClaudeNotFoundError(
      "Claude Code is not installed. Install it with the official installer " +
        "(https://code.claude.com/docs/en/setup) and sign in by running `claude` once.",
    );
  }
  const version = (deps.version ?? readVersion)(path);
  if (!version) {
    throw new ClaudeNotFoundError(`Could not read the Claude Code version from ${path}.`);
  }
  if (compareVersions(version, MIN_CLAUDE_VERSION) < 0) {
    throw new ClaudeNotFoundError(
      `Claude Code ${version} is older than the minimum supported version ${MIN_CLAUDE_VERSION}. ` +
        "Run `claude update`.",
    );
  }
  const found = { path, version };
  if (!injected) cached = found;
  return found;
}

/** Yalnız testler: önbelleği temizler. */
export function resetInstalledClaude(): void {
  cached = null;
}
