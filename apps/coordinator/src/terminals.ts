// Terminal sunucusu süreci: rol terminallerini (Claude Code oturumları) koordinatörden bağımsız tutar.
// Koordinatör başlatır (süreç ağacının dışında); koordinatör yeniden başlasa da terminaller sürer.
// Kullanım: node --import tsx src/terminals.ts [--yeni]  (penceresiz başlatma: team/remote-team.ts)   (--yeni: kayıtlı oturumlar sürdürülmez)
import { execFileSync } from "node:child_process";
import { basename, dirname } from "node:path";
import { logFile } from "@workspace/shared/yerlesim";
import { loadEnv, repoRoot } from "./env";
import { createLogger } from "./logger";
import { readInfo, serverAlive, openTerminalServer } from "./team/terminal-server";
import { TeamTerminals, teamFolder } from "./team/terminals";
import { resetBlocker } from "./team/reset-guard";

function headCommit(): string | null {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      windowsHide: true,
      timeout: 5000,
    })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const env = loadEnv();
  const log = createLogger(env.LOG_DIR, basename(logFile(env.LOG_DIR, "terminal-sunucusu.log")));
  const dataDir = dirname(env.DB_PATH);
  const stateDir = teamFolder(dataDir);

  // Tek sunucu: çalışan biri varsa (aynı oturumlar iki kez açılmasın) çık.
  const current = readInfo(stateDir);
  if (current && current.pid !== process.pid && (await serverAlive(current))) {
    log.warn({ pid: current.pid }, "terminal server is already running; this process is exiting");
    process.exit(0);
  }

  const fresh = process.argv.includes("--yeni");
  const team = new TeamTerminals(env.WORKSPACE_ROOT, dataDir, log);
  // Ekipten çıkan çalışan: açık işi ya da commit'lenmemiş değişikliği varken kapatılmaz.
  team.closeBlocker = resetBlocker(env.WORKSPACE_ROOT, stateDir);
  let server: Awaited<ReturnType<typeof openTerminalServer>> | null = null;
  const exit = (code: number) => {
    // pino dosya hedefi ayrı iş parçacığında: son satırlar yazılsın.
    log.flush();
    setTimeout(() => process.exit(code), 300);
  };
  server = await openTerminalServer(team, {
    stateDir,
    log,
    commit: headCommit(),
    depo: repoRoot,
    cikis: () => exit(0),
    kok: env.WORKSPACE_ROOT,
  });
  team.startAll(fresh);
  // Sürüm hatası veren boştaki terminal, yeni Claude Code sürümü etkinleşince aynı oturumla açılır.
  const versionTimer = setInterval(() => {
    try {
      team.surumIzle();
    } catch (err) {
      log.error({ err }, "claude version watcher error");
    }
  }, 30_000);
  versionTimer.unref();

  const close = (signal: string) => {
    log.info({ signal }, "terminal server is shutting down");
    void server?.kapat().finally(() => exit(0));
  };
  process.on("SIGINT", () => close("SIGINT"));
  process.on("SIGTERM", () => close("SIGTERM"));
  process.on("uncaughtException", (err) => {
    log.error({ err }, "terminal server: uncaught error");
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
