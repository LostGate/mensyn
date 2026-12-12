// Kapanış benzetimi (uçtan uca, gerçek süreçler): koordinatör taklidi + gerçek terminal sunucusu +
// sahte Claude. Üye çalışırken sunucu ve koordinatör süreç ağacıyla öldürülür (bilgisayar kapandı),
// sonra koordinatör yeniden açılır: yeni sunucu oturumları --resume ile açar, çalışan üyeye tek
// "[devam]" gider, boştaki üyeye hiçbir şey gitmez. İkinci senaryo `ekip kapanis` komutunu dener.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { closing } from "../cli/team";
import { repoRoot } from "../env";
import { SNAPSHOT_FILE, MARK_FILE, type Snapshot, type ClosingMarker } from "../shutdown";
import { assignTask } from "./task-ledger";
import { TOKEN_TITLE, readInfo, processAlive } from "./terminal-server";
import { teamFolder } from "./terminals";

const windows = process.platform === "win32";
const tsx = join(repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
const testProcessDir = join(import.meta.dirname, "test-process");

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

async function wait<T>(fn: () => T | undefined | null | false, ms = 60_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 250));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** SHUTDOWN_EVIDENCE verilirse senaryonun özeti ve günlüğü o dosyaya eklenir (elle kanıt için). */
const evidence = (name: string, summary: string, detail: string) => {
  if (process.env.SHUTDOWN_EVIDENCE)
    appendFileSync(process.env.SHUTDOWN_EVIDENCE, `=== ${name}: ${summary}\n${detail}\n`);
};
const pickLines = (output: string) =>
  output
    .split(/\r?\n/)
    .filter((l) => /^(DEVAM|BILGI) /.test(l))
    .join("\n");

function env(name: string) {
  const tmp = mkdtempSync(join(tmpdir(), `ws-kapanis-${name}-`));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    WORKSPACE_ROOT: tmp,
    DB_PATH: join(tmp, "veri", "workspace.db"),
    WORKTREE_DIR: join(tmp, "wt"),
    LOG_DIR: join(tmp, "logs"),
    WORKSPACE_CLAUDE_EXE: process.execPath,
    WORKSPACE_CLAUDE_PRE_ARGS: JSON.stringify([join(testProcessDir, "fake-claude.mjs")]),
    FAKE_CLAUDE_PROJECTS: join(tmp, "projeler"),
  };
  const stateDir = teamFolder(join(tmp, "veri"));
  const children: ChildProcess[] = [];

  async function coordinator() {
    const child = spawn(process.execPath, [tsx, join(testProcessDir, "shutdown-coordinator.ts")], {
      cwd: join(repoRoot, "apps", "coordinator"),
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    children.push(child);
    let output = "";
    child.stdout!.on("data", (d) => (output += String(d)));
    child.stderr!.on("data", (d) => (output += String(d)));
    const line = await wait(() => /HAZIR (.+)/.exec(output)?.[1], 90_000).catch(() => {
      throw new Error(`koordinatör taklidi hazır olmadı:\n${output}`);
    });
    const h = JSON.parse(line) as { sunucuPid: number; oturumlar: [string, string][] };
    return { child, ...h, cikti: () => output };
  }

  /** Koordinatörün yaptığı gibi kontrol kanalından üyeye mesaj (iş verme). */
  async function send(id: string, text: string) {
    const b = readInfo(stateDir)!;
    const ws = new WebSocket(`ws://127.0.0.1:${b.port}/kontrol`, {
      headers: { [TOKEN_TITLE]: b.anahtar },
    });
    await new Promise<void>((r, j) => {
      ws.on("open", () => ws.send(JSON.stringify({ t: "gonder", id, metin: text }), () => r()));
      ws.on("error", j);
    });
    await sleep(300);
    ws.close();
  }

  /** Bütün sahte Claude konuşma kayıtlarında, rol başına metni içeren kullanıcı istemi sayısı. */
  function prompts(sessions: [string, string][], part: string): Record<string, number> {
    const root = env.FAKE_CLAUDE_PROJECTS!;
    const out: Record<string, number> = {};
    if (!existsSync(root)) return out;
    for (const k of readdirSync(root))
      for (const f of readdirSync(join(root, k))) {
        const role = sessions.find(([, sid]) => `${sid}.jsonl` === f)?.[0] ?? f;
        const n = readFileSync(join(root, k, f), "utf8")
          .split("\n")
          .filter((l) => {
            if (!l.trim()) return false;
            const o = JSON.parse(l) as { type: string; message: { content: unknown } };
            return o.type === "user" && String(o.message.content).includes(part);
          }).length;
        if (n) out[role] = (out[role] ?? 0) + n;
      }
    return out;
  }

  const instant = () => {
    try {
      return JSON.parse(readFileSync(join(stateDir, SNAPSHOT_FILE), "utf8")) as Snapshot;
    } catch {
      return null;
    }
  };

  /** Bilgisayar kapanışı: koordinatör ve terminal sunucusu (oturumlarıyla) ağaçlarıyla öldürülür. */
  async function closeComputer(k: { child: ChildProcess; sunucuPid: number }) {
    killTree(k.sunucuPid);
    killTree(k.child.pid!);
    await wait(() => !processAlive(k.sunucuPid) && !processAlive(k.child.pid!));
  }

  function clear() {
    for (const c of children) if (c.pid) killTree(c.pid);
    const b = readInfo(stateDir);
    if (b && processAlive(b.pid)) killTree(b.pid);
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Windows: kapanan süreçler klasörü bir süre tutabilir; geçici klasör
    }
  }
  /** Bekleme düşerse tanı: taklidin çıktısı, günlük sonu ve kapanış dosyaları. */
  function diagnose(what: string, b: { cikti: () => string }): Error {
    const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "(yok)");
    const root = env.FAKE_CLAUDE_PROJECTS!;
    const transcripts = existsSync(root)
      ? readdirSync(root).flatMap((k) =>
          readdirSync(join(root, k)).map(
            (f) => `${k}/${f}:\n${read(join(root, k, f)).slice(-600)}`,
          ),
        )
      : [];
    return new Error(
      [
        `zaman aşımı: ${what}`,
        `çıktı:\n${b.cikti().slice(-3000)}`,
        `günlük:\n${read(join(env.LOG_DIR!, "kapanis-benzetim.log")).slice(-4000)}`,
        `anlık:\n${read(join(stateDir, SNAPSHOT_FILE))}`,
        `devam:\n${read(join(stateDir, "kapanis-devam.json"))}`,
        `istem kayıtları:\n${transcripts.join("\n") || "(yok)"}`,
      ].join("\n---\n"),
    );
  }
  async function waitContinue(b: { cikti: () => string }) {
    await wait(() => /^DEVAM /m.test(b.cikti()), 90_000).catch(() => {
      throw diagnose("DEVAM", b);
    });
  }
  /** Görüntü üyeyi çalışıyor yazana dek: gönderilen iş istemi turu başlattı. */
  async function waitRunning(b: { cikti: () => string }, id: string): Promise<Snapshot> {
    return wait(() => {
      const x = instant();
      return x?.uyeler.find((u) => u.id === id)?.calisiyor ? x : null;
    }, 90_000).catch(() => {
      throw diagnose(`${id} çalışıyor`, b);
    });
  }
  return {
    env,
    stateDir,
    koordinator: coordinator,
    gonder: send,
    istemler: prompts,
    bilgisayariKapat: closeComputer,
    devamBekle: waitContinue,
    calisiyorBekle: waitRunning,
    temizle: clear,
  };
}

describe.skipIf(!windows)("kapanış benzetimi (uçtan uca)", () => {
  const environments: ReturnType<typeof env>[] = [];
  afterAll(() => environments.forEach((o) => o.temizle()));

  it("çalışırken kapanan bilgisayar: çalışan üyeye tek [devam], boştakine hiçbir şey", async () => {
    const o = env("plansiz");
    environments.push(o);
    const a = await o.koordinator();
    assignTask(o.stateDir, {
      role: "calisan1",
      coordinator: "koordinator-workspace",
      project: "workspace",
      topic: "benzetim",
      repo: "sistem",
      followUp: false,
      time: Date.now(),
    });
    await o.gonder("calisan1", "[workspace] Yeni iş: kapanış benzetimi");
    // Görüntü çalışan üyeyi ve işini yazana dek beklenir.
    const g = await o.calisiyorBekle(a, "calisan1");
    expect(g.sunucu.startsWith(`${a.sunucuPid}@`)).toBe(true);
    expect(g.uyeler.filter((u) => u.calisiyor).map((u) => u.id)).toEqual(["calisan1"]);
    expect(g.uyeler.find((u) => u.id === "calisan1")!.is?.no).toBe(1);

    await o.bilgisayariKapat(a);
    const b = await o.koordinator();
    expect(b.sunucuPid).not.toBe(a.sunucuPid);
    await o.devamBekle(b);
    // Tekrar gitmediğini görmek için birkaç tik daha.
    await sleep(5_000);
    const proceed = o.istemler(b.oturumlar, "[devam]");
    expect(proceed).toEqual({ calisan1: 1 });
    expect(b.cikti().match(/^DEVAM /gm)).toHaveLength(1);
    expect(b.cikti()).toContain(
      "BILGI koordinator-workspace: [devam] calisan1 (#1) was cut off when the computer shut down",
    );
    const log = readFileSync(join(o.env.LOG_DIR!, "kapanis-benzetim.log"), "utf8");
    expect(log).toContain("shutdown: terminal server changed");
    evidence(
      "plansiz",
      `sunucu ${a.sunucuPid} → ${b.sunucuPid}; [devam] istemleri ${JSON.stringify(proceed)}`,
      `${pickLines(b.cikti())}\n${log}`,
    );
  }, 240_000);

  it("ekip kapanis: çalışan üye hazır der, işaret yazılır; açılışta devir notundan sürdürür", async () => {
    const o = env("planli");
    environments.push(o);
    const a = await o.koordinator();
    await o.gonder("calisan2", "[workspace] Yeni iş: planlı kapanış");
    await o.calisiyorBekle(a, "calisan2");
    const lines: string[] = [];
    const old = console.log;
    console.log = (s: string) => void lines.push(s);
    let code: number;
    try {
      code = await closing(
        { DB_PATH: o.env.DB_PATH!, WORKSPACE_ROOT: o.env.WORKSPACE_ROOT! },
        { bekleMs: 60_000 },
      );
    } finally {
      console.log = old;
    }
    expect(lines.join("\n")).toContain("Shutdown: 1/1 members ready");
    expect(code).toBe(0);
    const mark = JSON.parse(readFileSync(join(o.stateDir, MARK_FILE), "utf8")) as ClosingMarker;
    expect(mark.uyeler.map((u) => [u.id, u.hazir])).toEqual([["calisan2", true]]);
    expect(o.istemler(a.oturumlar, "[shutdown]")).toEqual({ calisan2: 1 });

    await o.bilgisayariKapat(a);
    const b = await o.koordinator();
    await o.devamBekle(b);
    await sleep(5_000);
    expect(o.istemler(b.oturumlar, "[devam] The computer was restarted")).toEqual({ calisan2: 1 });
    expect(o.istemler(b.oturumlar, "[devam]")).toEqual({ calisan2: 1 });
    expect(existsSync(join(o.stateDir, MARK_FILE))).toBe(false);
    evidence(
      "planli",
      `${lines.join(" | ")}; [devam] istemleri ${JSON.stringify(o.istemler(b.oturumlar, "[devam]"))}`,
      pickLines(b.cikti()),
    );
  }, 240_000);
});
