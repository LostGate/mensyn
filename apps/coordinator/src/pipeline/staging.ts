// Deneme ortamı (PLAN bölüm 10 "Test ortamı"): Workspace kendi deposunu değiştirdiğinde değişiklik,
// canlıya gitmeden önce görevin worktree'sinde kurulur, test edilir ve ayrı port + veritabanı
// kopyasıyla "deneme modunda" (görev işlemeyen) çalıştırılıp sağlık kontrolünden geçirilir.
import { spawn, execFile } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context } from "./context";

export interface StagingStep {
  name: string;
  ok: boolean;
  durationMs: number;
  output: string;
}

export interface StagingResult {
  ok: boolean;
  steps: StagingStep[];
}

export interface RunResult {
  code: number | null;
  output: string;
  timedOut: boolean;
}

export interface RunOptions {
  cwd: string;
  env?: Record<string, string | undefined>;
  timeoutMs: number;
  signal?: AbortSignal;
}

const OUTPUT_TAIL = 4000;

function killTree(pid: number): void {
  if (process.platform === "win32") {
    execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => {});
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // süreç zaten bitmiş
    }
  }
}

/** Kabuk komutunu çalıştırır; çıktının son kısmını ve çıkış kodunu döndürür. */
export function runCommand(command: string, opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      shell: true,
      windowsHide: true,
      detached: process.platform !== "win32",
    });
    let output = "";
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-OUTPUT_TAIL * 2);
    };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) killTree(child.pid);
    }, opts.timeoutMs);
    const onAbort = () => child.pid && killTree(child.pid);
    opts.signal?.addEventListener("abort", onAbort);
    child.on("close", (code) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({ code, output: output.slice(-OUTPUT_TAIL), timedOut });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, output: String(error), timedOut });
    });
  });
}

/** Arka planda uzun süre çalışacak bir süreç başlatır (deneme sunucuları). */
export function startBackground(
  command: string,
  opts: Omit<RunOptions, "timeoutMs">,
): { stop: () => void; output: () => string } {
  const child = spawn(command, {
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env },
    shell: true,
    windowsHide: true,
    detached: process.platform !== "win32",
  });
  let output = "";
  const append = (chunk: Buffer) => {
    output = (output + chunk.toString()).slice(-OUTPUT_TAIL);
  };
  child.stdout?.on("data", append);
  child.stderr?.on("data", append);
  return {
    stop: () => {
      if (child.pid && child.exitCode === null) killTree(child.pid);
    },
    output: () => output,
  };
}

export function freePort(preferred: number): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(freePort(preferred + 1)));
    server.listen(preferred, "127.0.0.1", () => {
      server.close(() => resolve(preferred));
    });
  });
}

export interface StagingDeps {
  run: (command: string, opts: RunOptions) => Promise<RunResult>;
  /** Deneme kurulumunu başlatıp sağlık kontrolü yapar; başarı ve açıklama döner. */
  deployCheck: (
    worktreePath: string,
    signal?: AbortSignal,
  ) => Promise<{ ok: boolean; output: string }>;
  now: () => number;
}

interface CheckStep {
  name: string;
  command: string;
  timeoutMs: number;
}

const CHECKS: CheckStep[] = [
  { name: "Dependencies", command: "npm install --no-audit --no-fund", timeoutMs: 10 * 60_000 },
  { name: "Tests", command: "npm test", timeoutMs: 10 * 60_000 },
  { name: "Type check", command: "npm run typecheck", timeoutMs: 5 * 60_000 },
  { name: "Lint", command: "npm run lint", timeoutMs: 5 * 60_000 },
  { name: "Web build", command: "npm run build:web", timeoutMs: 10 * 60_000 },
];

/** Deneme ortamını çalıştırır; ilk başarısız adımda durur. */
export async function runStaging(
  worktreePath: string,
  deps: StagingDeps,
  signal?: AbortSignal,
): Promise<StagingResult> {
  const steps: StagingStep[] = [];
  for (const check of CHECKS) {
    if (signal?.aborted) return { ok: false, steps };
    const started = deps.now();
    const r = await deps.run(check.command, {
      cwd: worktreePath,
      timeoutMs: check.timeoutMs,
      ...(signal ? { signal } : {}),
    });
    const ok = r.code === 0 && !r.timedOut;
    steps.push({
      name: check.name,
      ok,
      durationMs: deps.now() - started,
      output: r.timedOut
        ? `Timed out (${Math.round(check.timeoutMs / 60_000)} dk)\n${r.output}`
        : r.output,
    });
    if (!ok) return { ok: false, steps };
  }
  const started = deps.now();
  const deploy = await deps.deployCheck(worktreePath, signal);
  steps.push({
    name: "Staging deploy",
    ok: deploy.ok,
    durationMs: deps.now() - started,
    output: deploy.output,
  });
  return { ok: deploy.ok, steps };
}

/**
 * Gerçek deneme kurulumu: canlı veritabanının yedeği ayrı klasöre alınır, worktree'deki koordinatör
 * (deneme modu: görev işlemez) ve web ayrı portta başlatılır; sağlık kontrolü ve ana sayfa denetlenir.
 */
export function liveDeployCheck(ctx: Context) {
  return async (worktreePath: string, signal?: AbortSignal) => {
    const dir = mkdtempSync(join(tmpdir(), "ws-deneme-"));
    const dbCopy = join(dir, "workspace.db");
    const port = await freePort(4210);
    const log: string[] = [];
    const servers: ReturnType<typeof startBackground>[] = [];
    try {
      await (
        ctx.db as unknown as { $client: { backup: (p: string) => Promise<unknown> } }
      ).$client.backup(dbCopy);
      log.push(`Database copy: ${dbCopy}`);
      const env = {
        WORKSPACE_TEST_MODE: "1",
        DB_PATH: dbCopy,
        WORKTREE_DIR: join(dir, "worktrees"),
        LOG_DIR: join(dir, "logs"),
        WEB_PORT: String(port),
        NODE_ENV: "production",
      };
      servers.push(
        startBackground("npx tsx src/index.ts", {
          cwd: join(worktreePath, "apps", "coordinator"),
          env,
        }),
      );
      servers.push(
        startBackground(`npx next start -H 127.0.0.1 -p ${port}`, {
          cwd: join(worktreePath, "apps", "web"),
          env,
        }),
      );
      const head = (
        await runCommand("git rev-parse --short HEAD", { cwd: worktreePath, timeoutMs: 10_000 })
      ).output.trim();
      const deadline = Date.now() + 120_000;
      let lastError = "";
      while (Date.now() < deadline && !signal?.aborted) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          const res = await fetch(`http://127.0.0.1:${port}/api/saglik`, {
            signal: AbortSignal.timeout(5000),
          });
          const health = (await res.json()) as {
            ok?: boolean;
            coordinator?: { alive?: boolean };
            commit?: string | null;
          };
          if (!health.ok || !health.coordinator?.alive) {
            lastError = `Health: ${JSON.stringify(health).slice(0, 300)}`;
            continue;
          }
          if (
            head &&
            health.commit &&
            !head.startsWith(health.commit) &&
            !health.commit.startsWith(head)
          ) {
            lastError = `Expected commit ${head}, running ${health.commit}`;
            continue;
          }
          const home = await fetch(`http://127.0.0.1:${port}/`, {
            signal: AbortSignal.timeout(15_000),
          });
          if (home.status !== 200) {
            lastError = `Home page HTTP ${home.status}`;
            continue;
          }
          log.push(
            `Health check passed (port ${port}, commit ${health.commit}); home page loaded.`,
          );
          return { ok: true, output: log.join("\n") };
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error);
        }
      }
      log.push(`Staging deploy failed the health check: ${lastError}`);
      log.push("--- coordinator output ---", servers[0]?.output() ?? "");
      log.push("--- web output ---", servers[1]?.output() ?? "");
      return { ok: false, output: log.join("\n").slice(-OUTPUT_TAIL) };
    } finally {
      for (const s of servers) s.stop();
      await new Promise((r) => setTimeout(r, 1500));
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // süreçler dosyayı hâlâ tutuyorsa geçici klasör işletim sistemince temizlenir
      }
    }
  };
}
