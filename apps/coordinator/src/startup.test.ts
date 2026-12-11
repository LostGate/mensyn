// Uçtan uca açılış testi (yavaş: web derlemesi dahil; yalnız WS_STARTUP_TEST=1 ile çalışır).
// Gerçek açılış yolunu bu worktree'den, ayrı portta ve geçici veriyle taklit eder:
//   Electron main.cjs ensureServices → powershell (gizli konsol) start.ps1 -Sessiz
//   → koordinatör + web → koordinatör terminal sunucusunu başlatır.
// Ölçüt: masaüstünde yeni GÖRÜNÜR konsol/terminal penceresi açılmaz (EnumWindows + IsWindowVisible,
// scripts/visible-windows.ps1). Ardından "kapat-aç" iki biçimde taklit edilir: servisler terminaller
// kalarak yeniden başlar (aynı sunucuya bağlanır) ve tam kapatma sonrası yeniden açılış (yeni sunucu).
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { repoRoot } from "./env";
import { readInfo, processAlive } from "./team/terminal-server";

const run = process.platform === "win32" && process.env.WS_STARTUP_TEST === "1";
const PORT = 4250;
const CONSOLE_PROCESSES = /^(WindowsTerminal|conhost|OpenConsole|cmd|powershell|pwsh|node)$/i;

function windows(): Map<string, string> {
  const out = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      join(repoRoot, "scripts", "visible-windows.ps1"),
    ],
    { encoding: "utf8", windowsHide: true },
  );
  const m = new Map<string, string>();
  for (const line of out.split(/\r?\n/)) {
    const [hwnd, pid, name, title] = line.split("|");
    if (hwnd && name && CONSOLE_PROCESSES.test(name))
      m.set(hwnd, `${name} pid=${pid} "${title ?? ""}"`);
  }
  return m;
}

const newWindows = (before: Map<string, string>) =>
  [...windows()].filter(([h]) => !before.has(h)).map(([, v]) => v);

const wait = async <T>(
  fn: () => T | undefined | null | false | Promise<T | undefined | null | false>,
  ms: number,
) => {
  const son = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > son) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 1000));
  }
};

async function saglikli(): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/saglik`, {
      signal: AbortSignal.timeout(3000),
    });
    const b = (await r.json()) as { ok?: boolean; coordinator?: { alive?: boolean } };
    return b.ok === true && b.coordinator?.alive === true;
  } catch {
    return false;
  }
}

describe.skipIf(!run)("açılış yolu penceresiz (uçtan uca)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-acilis-"));
  const envFile = join(repoRoot, ".env");
  const envExisted = existsSync(envFile);
  // Yollar ve port AÇIKÇA geçici değerlere ezilir: ajan terminallerinin ortamında canlı Workspace'in
  // DB_PATH / LOG_DIR / WEB_PORT değerleri vardır ve .env'in önüne geçer (2026-10-08: ezilmeden çalışan
  // ilk denemede worktree koordinatörü canlı veritabanına bağlandı).
  const paths = {
    WORKSPACE_ROOT: tmp,
    DB_PATH: join(tmp, "veri", "workspace.db"),
    WORKTREE_DIR: join(tmp, "wt"),
    LOG_DIR: join(tmp, "logs"),
    WEB_PORT: String(PORT),
  };
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...paths,
    // Rol terminalleri gerçek Claude yerine sahte betik (ağ/abonelik kullanılmaz).
    WORKSPACE_CLAUDE_EXE: process.execPath,
    WORKSPACE_CLAUDE_PRE_ARGS: JSON.stringify([
      join(repoRoot, "apps", "coordinator", "src", "ekip", "test-sureci", "sahte-claude.mjs"),
    ]),
  };
  const ps = (script: string, ...args: string[]) =>
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        join(repoRoot, "scripts", script),
        ...args,
      ],
      { encoding: "utf8", windowsHide: true, env },
    );

  /** Electron'un ensureServices'i gibi (apps/desktop/main.cjs): gizli konsollu powershell ile start.ps1. */
  async function startElectronLike() {
    spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        join(repoRoot, "scripts", "start.ps1"),
        "-Sessiz",
      ],
      { cwd: repoRoot, env, stdio: "ignore", windowsHide: true },
    ).unref();
    await wait(saglikli, 360_000);
  }

  const server = () => readInfo(join(tmp, "veri", "ekip"));

  afterAll(() => {
    try {
      ps("stop.ps1");
    } catch {
      // zaten kapalı
    }
    if (!envExisted) rmSync(envFile, { force: true });
    rmSync(tmp, { recursive: true, force: true });
  });

  it("açılış, servis yeniden başlatma ve tam kapat-aç görünür pencere bırakmaz", async () => {
    if (envExisted) throw new Error("worktree'de .env var; test onu ezmez");
    // start.ps1 / stop.ps1 portu ve yolları yalnız .env dosyasından okur.
    writeFileSync(
      envFile,
      Object.entries(paths)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(""),
    );
    const before = windows();

    // 1. İlk açılış: servisler ve koordinatörün başlattığı terminal sunucusu.
    await startElectronLike();
    const first = await wait(() => {
      const b = server();
      return b && processAlive(b.pid) ? b : null;
    }, 60_000);
    await new Promise((r) => setTimeout(r, 4000)); // pty'ler açılsın
    expect(newWindows(before)).toEqual([]);
    expect(readFileSync(join(tmp, "logs", "terminal-server.log"), "utf8")).toContain(
      "terminal opened",
    );

    // 2. Uygulama yeniden açılırken servisler sağlıklıysa start.ps1 -Sessiz dokunmaz (terminaller de sürer).
    await startElectronLike();
    await new Promise((r) => setTimeout(r, 8000)); // koordinatör sunucuya yeniden bağlansın
    expect(server()?.pid).toBe(first.pid);
    expect(processAlive(first.pid)).toBe(true);
    expect(newWindows(before)).toEqual([]);

    // 3. Tam kapatma (terminaller dahil) ve yeniden açılış: yeni sunucu da penceresiz.
    ps("stop.ps1");
    await wait(() => !processAlive(first.pid), 30_000);
    await startElectronLike();
    const second = await wait(() => {
      const b = server();
      return b && b.pid !== first.pid && processAlive(b.pid) ? b : null;
    }, 60_000);
    await new Promise((r) => setTimeout(r, 4000));
    expect(second.pid).not.toBe(first.pid);
    expect(newWindows(before)).toEqual([]);
  }, 900_000);
});
