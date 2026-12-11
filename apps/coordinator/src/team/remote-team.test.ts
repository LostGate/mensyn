// Uçtan uca: terminal sunucusu ayrı süreçte; koordinatör süreç ağacıyla öldürülse de Claude Code
// oturumları (burada sahte claude) yaşar, yeni koordinatör aynı terminallere bağlanır. Kod eskiyince
// günlük yenilemede sunucu yeni kodla, yeni oturumlarla açılır.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { terminalRoleList } from "@workspace/shared";
import { repoRoot } from "../env";
import { createLogger } from "../logger";
import { readInfo, processAlive } from "./terminal-server";
import { startTerminalServer } from "./server";
import { teamFolder } from "./terminals";
import { RemoteTeam, terminalServerStarter } from "./remote-team";

const windows = process.platform === "win32";
const tsx = join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
const testProcessDir = join(import.meta.dirname, "test-process");

const emptyPort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

const killTree = (pid: number) => {
  try {
    execFileSync("taskkill", ["/T", "/F", "/PID", String(pid)], {
      windowsHide: true,
      stdio: "ignore",
    });
  } catch {
    // zaten kapalı
  }
};

async function wait<T>(fn: () => T | undefined | null | false, ms = 40_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 200));
  }
}

/**
 * Sürecin görünür penceresi var mı: kendi pencere tutamacı ve kendisinin ya da (yaşıyorsa) üst sürecinin
 * altında başsız olmayan bir konsol (conhost / OpenConsole / Windows Terminal). conpty'nin her pty için
 * açtığı `conhost --headless` görünür değildir, sayılmaz.
 */
function visibleWindow(pid: number): { pencere: string; consoles: string[]; ust: number | null } {
  const out = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `$h = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}"; ` +
        // Üst PID'deki süreç çocuktan sonra başladıysa asıl üst ölmüş, PID yeniden verilmiştir
        // (2026-10-20: teslim testinde `ust: 32152` geldi; 200–570 süreçte bir yeniden kullanılıyor).
        `$u = if ($h.ParentProcessId) { Get-CimInstance Win32_Process -Filter "ProcessId=$($h.ParentProcessId)" }; ` +
        `$ust = if ($u -and $u.CreationDate -le $h.CreationDate) { $h.ParentProcessId } else { 0 }; ` +
        `'PENCERE ' + (Get-Process -Id ${pid}).MainWindowHandle; 'UST ' + $ust; ` +
        `foreach ($x in @(${pid}, $ust)) { if ($x) { Get-CimInstance Win32_Process -Filter "ParentProcessId=$x" | ` +
        `Where-Object { $_.Name -match 'conhost|OpenConsole|WindowsTerminal' -and $_.CommandLine -notmatch '--headless' } | ` +
        `ForEach-Object { 'KONSOL ' + $_.CommandLine } } }`,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  const line = (on: string) =>
    out
      .split(/\r?\n/)
      .filter((l) => l.startsWith(on))
      .map((l) => l.slice(on.length).trim());
  const upper = Number(line("UST ")[0] ?? 0);
  return { pencere: line("PENCERE ")[0] ?? "", consoles: line("KONSOL "), ust: upper || null };
}

/** Arayüz gibi /terminal/<rol>'e bağlanır, gelen metni biriktirir. */
function window(port: number, role: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/terminal/${role}`, {
    origin: "http://127.0.0.1:4100",
  });
  const p = { ws, metin: "" };
  ws.on("message", (data) => {
    const m = JSON.parse(String(data)) as { t: string; d?: string };
    if (m.t === "o") p.metin += m.d ?? "";
  });
  return p;
}

describe.skipIf(!windows)("terminal sunucusu (uçtan uca)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-terminaller-"));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    WORKSPACE_ROOT: tmp,
    DB_PATH: join(tmp, "veri", "workspace.db"),
    WORKTREE_DIR: join(tmp, "wt"),
    LOG_DIR: join(tmp, "logs"),
    WORKSPACE_CLAUDE_EXE: process.execPath,
    WORKSPACE_CLAUDE_PRE_ARGS: JSON.stringify([join(testProcessDir, "fake-claude.mjs")]),
  };
  const stateDir = teamFolder(join(tmp, "veri"));
  const children: ChildProcess[] = [];

  /** Koordinatör taklidi süreci; HAZIR olunca terminal sunucusu PID'i ile döner. */
  async function coordinator(port: number) {
    const child = spawn(
      process.execPath,
      [tsx, join(testProcessDir, "coordinator-mock.ts"), String(port)],
      {
        cwd: join(repoRoot, "apps", "coordinator"),
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    children.push(child);
    let output = "";
    child.stdout!.on("data", (d) => (output += String(d)));
    child.stderr!.on("data", (d) => (output += String(d)));
    const line = await wait(() => /HAZIR (.+)/.exec(output)?.[1], 60_000).catch(() => {
      throw new Error(`koordinatör taklidi hazır olmadı:\n${output}`);
    });
    const { sunucuPid: serverPid } = JSON.parse(line) as { sunucuPid: number };
    return { child, sunucuPid: serverPid };
  }

  afterAll(() => {
    for (const c of children) if (c.pid) killTree(c.pid);
    const b = readInfo(stateDir);
    if (b && processAlive(b.pid)) killTree(b.pid);
    // Windows: sonlandırılan terminal süreçleri klasörü bir süre tutabilir (paralel yükte EPERM).
    // Geçici klasör; silinemezse testi düşürmez (2 sn denendikten sonra işletim sistemine kalır).
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (e) {
      if (
        (e as NodeJS.ErrnoException).code !== "EPERM" &&
        (e as NodeJS.ErrnoException).code !== "EBUSY"
      )
        throw e;
    }
  });

  it("koordinatör ağacıyla kapansa da terminaller sürer; yeni koordinatör aynı oturumlara bağlanır", async () => {
    // 1. Koordinatör açılır, terminal sunucusunu kendi ağacının dışında başlatır.
    const portA = await emptyPort();
    const a = await coordinator(portA);
    const pA = window(portA, "calisan1");
    const claudePid = Number(
      (await wait(() => /SAHTE-CLAUDE calisan1 pid=(\d+)/.exec(pA.metin)))[1],
    );
    pA.ws.close();

    // 2. Koordinatör süreç ağacıyla öldürülür (stop.ps1 -Yalniz coordinator gibi).
    killTree(a.child.pid!);
    await wait(() => !processAlive(a.child.pid!));
    expect(processAlive(a.sunucuPid)).toBe(true);
    expect(processAlive(claudePid)).toBe(true);

    // 3. Yeni koordinatör yeni sunucu açmaz, var olana bağlanır; terminal ekranı ve süreç aynı.
    const portB = await emptyPort();
    const b = await coordinator(portB);
    expect(b.sunucuPid).toBe(a.sunucuPid);

    // Penceresiz: ne kendi penceresi ne görünür konsolu var; üst süreci yok (ağaç dışında).
    const g = visibleWindow(a.sunucuPid);
    expect(g).toEqual({ pencere: "0", consoles: [], ust: null });
    // Günlük UTF-8 olarak LOG_DIR/terminal-sunucusu.log'a yazılır.
    const log = readFileSync(join(tmp, "logs", "terminal-sunucusu.log"), "utf8");
    expect(log).toContain("terminal server listening");
    expect(log).toContain("terminal opened");
    const pB = window(portB, "calisan1");
    await wait(() => pB.metin.includes(`SAHTE-CLAUDE calisan1 pid=${claudePid}`));
    pB.ws.send(JSON.stringify({ t: "i", d: "merhaba\r" }));
    await wait(() => pB.metin.includes("YANKI:merhaba"));
    pB.ws.close();
    killTree(b.child.pid!);
  }, 180_000);

  it("kod eskiyince günlük yenilemede sunucu yeni kodla ve yeni oturumlarla açılır", async () => {
    const old = readInfo(stateDir)!;
    expect(processAlive(old.pid)).toBe(true);
    const team = new RemoteTeam({
      stateDir,
      workspaceRoot: tmp,
      log: createLogger(join(tmp, "logs"), "test-ekip.log"),
      startServer: terminalServerStarter(repoRoot, env),
      isServerOld: () => true,
    });
    team.start();
    const port = await emptyPort();
    const log = createLogger(join(tmp, "logs"), "test.log");
    const wss = startTerminalServer(team.bindTerminal, { port, webPort: 4100, log });
    try {
      await wait(() => team.bagli);
      // Mesaj iletimi: sunucudaki terminale kullanıcı yazmış gibi gider.
      expect(team.submit("calisan4", "selam")).toBe(true);
      team.yenileHepsi();
      const fresh = await wait(() => {
        const b = readInfo(stateDir);
        return b && b.pid !== old.pid && team.bagli && team.sunucu?.pid === b.pid ? b : null;
      }, 90_000);
      // Eski sunucu kapanıyor olabilir: ölmesini bekle (yaşamaya devam ederse zaman aşımıyla düşer).
      await wait(() => !processAlive(old.pid));
      expect(fresh.pid).not.toBe(old.pid);
      await wait(
        () =>
          team.snapshot().length === terminalRoleList().length &&
          team.snapshot().every((u) => u.open),
      );
      // Kayıtlı oturum sürdürülmez, yenisi açılır (--session-id).
      const p = window(port, "calisan1");
      await wait(() => /SAHTE-CLAUDE calisan1 pid=\d+ yeni/.test(p.metin));
      p.ws.close();
      // İş değişimi: rolün penceresinden yeni oturum; sunucu kaynağı "is_degisimi" diye bildirir.
      const before = Date.now();
      expect(await team.newSession("calisan2")).toBe(true);
      const y = await wait(() => {
        const u = team.snapshot().find((x) => x.id === "calisan2");
        return u?.open && u.yenileme && u.yenileme.time >= before ? u.yenileme : null;
      });
      expect(y.kaynak).toBe("is_degisimi");
    } finally {
      team.stop();
      wss.close();
    }
  }, 180_000);
});

describe.skipIf(!windows)("görünür pencere denetimi: üst süreç", () => {
  it("yaşayan üst sayılır; üstü ölmüş sürecin üstü sayılmaz", () => {
    expect(visibleWindow(process.pid).ust).toBe(process.ppid);
    const out = execFileSync(
      process.execPath,
      [
        "-e",
        `const c=require("child_process").spawn(process.execPath,["-e","setTimeout(()=>{},30000)"],{detached:true,stdio:"ignore",windowsHide:true});c.unref();console.log(c.pid)`,
      ],
      { encoding: "utf8", windowsHide: true },
    );
    const orphan = Number(out.trim());
    try {
      expect(visibleWindow(orphan).ust).toBeNull();
    } finally {
      killTree(orphan);
    }
  });
});
