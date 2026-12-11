// Servis betikleri: stop.ps1 seçici durdurur, terminal sunucusunu (ekip terminalleri) yalnızca tam
// kapatmada durdurur; canlı güncelleme betikleri sözdizimi hatasız.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { repoRoot } from "./env";
import { processAlive } from "./team/terminal-server";

const windows = process.platform === "win32";

function ps(args: string[]): string {
  return execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], {
    encoding: "utf8",
    windowsHide: true,
  });
}

describe.skipIf(!windows)("servis betikleri", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-betik-"));
  const children: ChildProcess[] = [];
  const sleeping = () => {
    const c = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      stdio: "ignore",
      windowsHide: true,
    });
    children.push(c);
    return c.pid!;
  };

  afterAll(() => {
    for (const c of children) c.kill();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("betikler sözdizimi hatasız", () => {
    for (const name of [
      "stop.ps1",
      "live-update.ps1",
      "rollback-tree.ps1",
      "deps-install.ps1",
      "desktop-deps.ps1",
      "start.ps1",
      "update.ps1",
      "visible-windows.ps1",
      "web-build.ps1",
    ]) {
      const out = ps([
        "-Command",
        `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${join(repoRoot, "scripts", name)}', [ref]$null, [ref]$e); $e.Count`,
      ]);
      expect(out.trim(), name).toBe("0");
    }
  });

  it("stop.ps1: -Yalniz yalnızca adı verileni, -TerminallerKalsin terminal sunucusu dışındakileri durdurur", async () => {
    mkdirSync(join(tmp, "scripts"));
    mkdirSync(join(tmp, "veri", "ekip"), { recursive: true });
    copyFileSync(join(repoRoot, "scripts", "stop.ps1"), join(tmp, "scripts", "stop.ps1"));
    writeFileSync(join(tmp, ".env"), `DB_PATH=${join(tmp, "veri", "workspace.db")}\n`);
    const [coord, web, terminals] = [sleeping(), sleeping(), sleeping()];
    await new Promise((r) => setTimeout(r, 500));
    const pidFile = join(tmp, "scripts", ".calisan.pids");
    writeFileSync(pidFile, `coordinator=${coord}\nweb=${web}\n`);
    const info = join(tmp, "veri", "ekip", "terminal-sunucusu.json");
    writeFileSync(
      info,
      JSON.stringify({
        pid: terminals,
        port: 1,
        anahtar: "x",
        baslangic: new Date().toISOString(),
      }),
    );
    const stop = (...args: string[]) => ps(["-File", join(tmp, "scripts", "stop.ps1"), ...args]);

    stop("-Yalniz", "coordinator");
    expect(processAlive(coord)).toBe(false);
    expect(processAlive(web)).toBe(true);
    expect(processAlive(terminals)).toBe(true);
    expect(readFileSync(pidFile, "utf8").trim()).toBe(`web=${web}`);

    stop("-TerminallerKalsin");
    expect(processAlive(web)).toBe(false);
    expect(processAlive(terminals)).toBe(true);
    expect(existsSync(pidFile)).toBe(false);

    stop();
    expect(processAlive(terminals)).toBe(false);
    expect(existsSync(info)).toBe(false);
  }, 60_000);

  it("web-build.ps1: etkin klasör işareti, diğer klasör; geçersiz işaret varsayılana düşer", () => {
    const root = join(tmp, "dist");
    mkdirSync(join(root, "apps", "web", ".next-b"), { recursive: true });
    const script = join(repoRoot, "scripts", "web-build.ps1");
    const read = () =>
      ps([
        "-Command",
        `. '${script}'; $a = Get-WebActive '${root}'; "$a|$(Get-WebOther $a)"`,
      ]).trim();
    expect(read()).toBe(".next|.next-b"); // işaret yok
    ps(["-Command", `. '${script}'; Set-WebActive '${root}' '.next-b'`]);
    expect(read()).toBe(".next|.next-b"); // .next-b derlemesi (BUILD_ID) yok: güvenli varsayılan
    writeFileSync(join(root, "apps", "web", ".next-b", "BUILD_ID"), "x");
    expect(read()).toBe(".next-b|.next");
    writeFileSync(join(root, "apps", "web", ".next-aktif"), "..\\baska");
    expect(read()).toBe(".next|.next-b");
  });

  it("live-update.ps1: derleme hata verirse hiçbir servis durdurulmaz, eski sürüm çalışır, geri alma yok", async () => {
    const root = join(tmp, "canli");
    mkdirSync(join(root, "scripts"), { recursive: true });
    mkdirSync(join(root, "apps", "web", ".next"), { recursive: true });
    writeFileSync(join(root, "apps", "web", ".next", "BUILD_ID"), "eski");
    for (const name of [
      "live-update.ps1",
      "web-build.ps1",
      "rollback-tree.ps1",
      "deps-install.ps1",
      "stop.ps1",
    ])
      copyFileSync(join(repoRoot, "scripts", name), join(root, "scripts", name));
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        name: "x",
        private: true,
        scripts: { "build:web": "node -e process.exit(3)" },
      }),
    );
    writeFileSync(join(root, ".env"), `LOG_DIR=${join(root, "logs")}\n`);
    writeFileSync(join(root, ".gitignore"), "logs/\nscripts/.calisan.pids\napps/web/.next*\n");
    const g = (...a: string[]) =>
      execFileSync("git", a, { windowsHide: true, cwd: root, encoding: "utf8" }).trim();
    g("init", "-q", "-b", "main");
    g("config", "user.name", "T");
    g("config", "user.email", "t@example.com");
    g("add", ".");
    g("commit", "-qm", "init");
    const head = g("rev-parse", "HEAD");
    const [coord, web] = [sleeping(), sleeping()];
    await new Promise((r) => setTimeout(r, 500));
    writeFileSync(join(root, "scripts", ".calisan.pids"), `coordinator=${coord}\nweb=${web}\n`);

    let code = 0;
    try {
      ps([
        "-File",
        join(root, "scripts", "live-update.ps1"),
        "-Onceki",
        head,
        "-Hedef",
        head,
        "-Web",
        "-Ayrik", // eşzamanlı yol: elle çağrının kendini ayrık açması burada istenmez
      ]);
    } catch (e) {
      code = (e as { status?: number }).status ?? -1;
    }
    expect(code).toBe(1);
    expect(processAlive(coord)).toBe(true); // eski sürüm hiç durmadı
    expect(processAlive(web)).toBe(true);
    expect(existsSync(join(root, "apps", "web", ".next-aktif"))).toBe(false); // etkin klasör aynı
    expect(g("log", "--format=%s")).toBe("init"); // geri alma commit'i yok
    const log = readFileSync(join(root, "logs", "update.log"), "utf8");
    expect(log).toContain("[basarisiz]");
    expect(log).toContain("eski sürüm çalışmaya devam ediyor");
  }, 120_000);
});
