// Yükleyici: üretim yardımcıları, mensyn.iss ↔ setup.ps1 sözleşmesi (adım anahtarları, işaret satırları,
// metinler), kök klasör kuralı (-CheckRoot) ve kaldırma betiği (veri kalır, başka kurulumlara dokunmaz).
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { bmp24 } from "./art.mjs";
import {
  innoVersion,
  issDefines,
  KIT_CMD,
  latestTag,
  parseArgs,
  TREE_PATHS,
  UPSTREAM,
} from "./build.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPTS = join(HERE, "..");
const win = process.platform === "win32";
const iss = readFileSync(join(HERE, "mensyn.iss"), "utf8");
const setup = readFileSync(join(SCRIPTS, "setup.ps1"), "utf8");
const temps = [];
const temp = (p) => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
const ps = (file, args) =>
  spawnSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", file, ...args],
    { encoding: "utf8", windowsHide: true },
  );

describe("build helpers", () => {
  it("parses --key value pairs and rejects a missing value", () => {
    expect(parseArgs(["--tag", "v1.2.3", "--out", "x.exe"])).toEqual({
      tag: "v1.2.3",
      out: "x.exe",
    });
    expect(() => parseArgs(["--tag"])).toThrow(/needs a value/);
  });
  it("picks the newest version tag, betas below the release", () => {
    expect(latestTag(["v0.1.0", "v0.10.0", "v0.2.0", "junk"])).toBe("v0.10.0");
    expect(latestTag(["v1.0.0-beta.2", "v1.0.0", "v1.0.0-beta.9"])).toBe("v1.0.0");
    expect(latestTag(["nope"])).toBeNull();
  });
  it("turns tags into Inno's numeric version", () => {
    expect(innoVersion("v1.2.3")).toBe("1.2.3.0");
    expect(innoVersion("v0.2.0-beta.4")).toBe("0.2.0.4");
    expect(() => innoVersion("main")).toThrow();
  });
  it("passes every define mensyn.iss uses", () => {
    const defs = issDefines({
      tag: "v0.2.0",
      staging: "C:\\s",
      out: "C:\\o\\Mensyn-Setup.exe",
      upstream: "https://x/y.git",
    });
    const names = defs.map((d) => /^\/D(\w+)=/.exec(d)?.[1]);
    const used = [...new Set([...iss.matchAll(/\{#(\w+)\}/g)].map((m) => m[1]))];
    for (const n of used) expect(names).toContain(n);
    expect(defs).toContain("/DOutputBase=Mensyn-Setup");
    expect(() =>
      issDefines({ tag: "v1.0.0", staging: "s", out: "o.exe", upstream: 'a"b' }),
    ).toThrow();
  });
  it("stages what setup.ps1 needs before the version folder exists", () => {
    expect(TREE_PATHS).toEqual(expect.arrayContaining(["scripts", "packages/shared"]));
  });
  it("writes a bottom-up 24-bit BMP with padded rows", () => {
    const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]); // 2x2
    const b = bmp24(2, 2, rgb);
    expect(b.toString("ascii", 0, 2)).toBe("BM");
    expect(b.readInt32LE(18)).toBe(2);
    expect(b.readUInt16LE(28)).toBe(24);
    expect(b.length).toBe(54 + 8 * 2);
    // alt satır (mavi, gri) önce, BGR sırasıyla
    expect([...b.subarray(54, 60)]).toEqual([255, 0, 0, 30, 20, 10]);
    expect([...b.subarray(62, 68)]).toEqual([0, 0, 255, 0, 255, 0]);
  });
});

describe("mensyn.iss ↔ setup.ps1 contract", () => {
  const stepKeys = [...setup.matchAll(/\bStep "[^"]+" "(\w+)"/g)].map((m) => m[1]);
  const handled = [...iss.matchAll(/Key = '(\w+)'/g)].map((m) => m[1]);
  it("every step the installer shows is emitted by setup.ps1", () => {
    expect(handled.length).toBeGreaterThan(5);
    for (const k of handled) expect(stepKeys).toContain(k);
    // Kullanıcı kurulumunda koşan ve ekranda anlamı olan adımlar eşlenmiş.
    for (const k of ["prereqs", "folder", "code", "settings", "packages", "build", "shortcut"])
      expect(handled).toContain(k);
  });
  it("setup.ps1 writes the markers the installer parses", () => {
    for (const m of ["##mensyn:step:", "##mensyn:error:", "##mensyn:log:", "##mensyn:done:"]) {
      expect(setup).toContain(m);
      expect(iss).toContain(m);
    }
  });
  it("runs setup.ps1 in user-install mode, unattended", () => {
    for (const a of [
      "-Bundle",
      "-Tag {#Tag}",
      "-Unattended",
      "-InstallPrereqs",
      "-NoSignIn",
      "-NoStart",
      "-Progress",
    ])
      expect(iss).toContain(a);
    expect(iss).toContain("-CheckRoot -Root");
  });
  it("asks once for Claude Code folder trust and passes it to setup.ps1", () => {
    expect(iss).toMatch(/^Name: "trustfolder"; Description: "\{cm:TaskTrust\}"$/m);
    expect(iss).toContain(
      "if WizardIsTaskSelected('trustfolder') then Params := Params + ' -TrustFolder';",
    );
    expect(setup).toMatch(/\[switch\]\$TrustFolder/);
    for (const n of ["WizardSelectTasks", "SelectTasksDesc", "SelectTasksLabel2"])
      for (const l of ["tr", "en"]) expect(iss).toMatch(new RegExp(`^${l}\\.${n}=`, "m"));
  });
  it("has every custom message in Turkish and English", () => {
    const used = [
      ...new Set([...iss.matchAll(/(?:CustomMessage\('|\{cm:)(\w+)/g)].map((m) => m[1])),
    ];
    expect(used.length).toBeGreaterThan(10);
    for (const n of used) {
      expect(iss).toMatch(new RegExp(`^tr\\.${n}=`, "m"));
      expect(iss).toMatch(new RegExp(`^en\\.${n}=`, "m"));
    }
  });
  it("drops inherited Mensyn settings so a second install never opens another install's database", () => {
    const clear = "'^(WORKSPACE_|DB_PATH$|LOG_DIR$|WEB_PORT$)'";
    expect(setup).toContain(clear);
    expect(readFileSync(join(SCRIPTS, "start.ps1"), "utf8")).toContain(clear);
    expect(iss).toContain(clear.replace(/'/g, "''"));
  });
  it("installs per user, registers a PowerShell uninstall entry and skips launch entries when silent", () => {
    expect(iss).toMatch(/^PrivilegesRequired=lowest$/m);
    expect(iss).toMatch(/Result := 'C:\\Mensyn'/);
    // Kaldırma imzasız unins000.exe ile değil (Akıllı Uygulama Denetimi engelliyor): powershell + uninstall.ps1.
    expect(iss).toMatch(/^Uninstallable=no$/m);
    expect(iss).toMatch(
      /ValueName: "UninstallString"; ValueData: .*powershell\.exe.*\\uninstall\\uninstall\.ps1.*-Lang \{language\} -Interactive"/,
    );
    expect(iss).toMatch(/ValueName: "InstallLocation"; ValueData: "\{app\}"/);
    for (const line of iss.split(/\r?\n/).filter((l) => l.includes("Flags: postinstall")))
      expect(line).toContain("skipifsilent");
  });
  it("signs only when a sign command is given", () => {
    const base = { tag: "v1.0.0", staging: "s", out: "o.exe" };
    expect(issDefines(base).some((d) => d.startsWith("/S") || d === "/DSign=1")).toBe(false);
    const cmd = "signtool sign /fd sha256 /a $f";
    expect(issDefines({ ...base, sign: cmd })).toEqual(
      expect.arrayContaining(["/DSign=1", `/SMensynSign=${cmd}`]),
    );
    expect(() => issDefines({ ...base, sign: "signtool sign /a" })).toThrow(/\$f/);
    expect(iss).toMatch(/#ifdef Sign\r?\n(;.*\r?\n)?SignTool=MensynSign\r?\n[^#]*#endif/);
  });
});

describe("get-mensyn.ps1 contract", () => {
  const one = readFileSync(join(SCRIPTS, "get-mensyn.ps1"));
  const text = one.toString("utf8");
  it("has no BOM (irm | iex would run the BOM as a command)", () => {
    expect(one.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
  });
  it("installs a user install the way the exe does and registers the same Programs entry", () => {
    expect(text).toMatch(/"-Bundle", \$repo, "-Tag", \$tag/);
    expect(text).toContain("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Mensyn");
    expect(text).toMatch(
      /`"\$ps`" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"\$dir\\uninstall\.ps1`" -Root `"\$root`" -Lang \$lang -Interactive/,
    );
    expect(setup).toMatch(/\$Bundle -notmatch '\^\[a-z\]/);
  });
  it("offline kit: Kur.cmd runs the one-liner as a user install from the kit's bundle", () => {
    expect(KIT_CMD).toMatch(/^[\x20-\x7e\r\n]*$/); // cmd.exe: yalnız ASCII
    expect(KIT_CMD.split("\r\n").length).toBeGreaterThan(3);
    expect(KIT_CMD).toContain("$env:MENSYN_KIND='user'");
    expect(KIT_CMD).toContain("$env:MENSYN_REPO='%~dp0mensyn.bundle'");
    expect(KIT_CMD).toContain("'%~dp0get-mensyn.ps1' | Invoke-Expression");
    expect(text).toContain('(Split-Path -Parent $repo) "scripts\\setup.ps1"');
  });
  it("points at the Mensyn repository, the same one the installer updates from", () => {
    expect(UPSTREAM).toBe("https://github.com/LostGate/mensyn.git");
    expect(text).toContain(`$site = "${UPSTREAM.replace(/\.git$/, "")}"`);
    expect(text).toContain('"https://raw.githubusercontent.com/LostGate/mensyn/main"');
    expect(text).toContain(
      "irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex",
    );
    expect(text).not.toMatch(/MENSYN_OWNER|MENSYN_URL/);
  });
  it("never waits on a git credential prompt and explains an unreachable repository", () => {
    expect(text).toContain('$env:GIT_TERMINAL_PROMPT = "0"; $env:GCM_INTERACTIVE = "never"');
    expect(text).toContain("throw (Get-Unreachable $source)");
    expect(text).toContain('throw (Get-Unreachable "git clone $repo")');
  });
});

describe.runIf(win)("setup.ps1 -CheckRoot", () => {
  const check = (root) => ps(join(SCRIPTS, "setup.ps1"), ["-CheckRoot", "-Root", root]);
  it("accepts a plain folder and rejects spaces, Desktop and a developer checkout", () => {
    const base = temp("mensyn-root-");
    expect(check(join(base, "Mensyn")).status).toBe(0);
    const spaced = check(join(base, "My Mensyn"));
    expect(spaced.status).toBe(1);
    expect(spaced.stdout).toMatch(/boşluk/);
    const desktop = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
      { encoding: "utf8", windowsHide: true },
    ).trim();
    expect(check(join(desktop, "Mensyn")).status).toBe(1);
    const dev = join(base, "dev");
    mkdirSync(join(dev, "system"), { recursive: true });
    const r = check(dev);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/geliştirici kurulumu/);
  });
  it("accepts a root whose system is a junction (re-running the installer)", () => {
    const base = temp("mensyn-root-");
    mkdirSync(join(base, "core", "v0.1.0"), { recursive: true });
    execFileSync(
      "cmd.exe",
      ["/d", "/c", "mklink", "/J", join(base, "system"), join(base, "core", "v0.1.0")],
      { windowsHide: true },
    );
    expect(check(base).status).toBe(0);
  });
});

describe.runIf(win)("uninstall.ps1", () => {
  const userInstall = () => {
    const root = temp("mensyn-uninst-");
    const v = join(root, "core", "v0.1.0");
    mkdirSync(join(root, "core", "repo.git"), { recursive: true });
    mkdirSync(join(v, "node_modules", "x"), { recursive: true });
    writeFileSync(join(v, "package.json"), "{}");
    execFileSync("attrib", ["+r", join(v, "package.json")], { windowsHide: true });
    mkdirSync(join(root, "data", "config"), { recursive: true });
    writeFileSync(join(root, "data", "config", ".env"), "WEB_PORT=4999\n");
    mkdirSync(join(root, "projects", "p"), { recursive: true });
    writeFileSync(join(root, "projects", "p", "notes.md"), "keep");
    execFileSync("cmd.exe", ["/d", "/c", "mklink", "/J", join(root, "system"), v], {
      windowsHide: true,
    });
    return root;
  };
  it("removes the core and the junction, keeps data and projects", () => {
    const root = userInstall();
    const r = ps(join(SCRIPTS, "uninstall.ps1"), ["-Root", root]);
    expect(r.status).toBe(0);
    expect(existsSync(join(root, "system"))).toBe(false);
    expect(existsSync(join(root, "core"))).toBe(false);
    expect(readFileSync(join(root, "projects", "p", "notes.md"), "utf8")).toBe("keep");
    expect(existsSync(join(root, "data", "config", ".env"))).toBe(true);
    expect(r.stdout).toMatch(/Kaldırma tamamlandı/);
  });
  it("touches nothing in a developer install", () => {
    const root = temp("mensyn-uninst-");
    mkdirSync(join(root, "system", "scripts"), { recursive: true });
    mkdirSync(join(root, "core", "repo.git"), { recursive: true });
    const r = ps(join(SCRIPTS, "uninstall.ps1"), ["-Root", root]);
    expect(r.status).toBe(0);
    expect(existsSync(join(root, "system", "scripts"))).toBe(true);
    expect(existsSync(join(root, "core", "repo.git"))).toBe(true);
  });
  it("leaves a folder that is not a Mensyn core alone", () => {
    const root = temp("mensyn-uninst-");
    mkdirSync(join(root, "core", "something"), { recursive: true });
    ps(join(SCRIPTS, "uninstall.ps1"), ["-Root", root]);
    expect(existsSync(join(root, "core", "something"))).toBe(true);
  });
});

describe("get-mensyn.ps1 default source", () => {
  const text = readFileSync(join(SCRIPTS, "get-mensyn.ps1"), "utf8");
  it("points at the published repository, with no placeholder left", () => {
    expect(text).toContain('$site = "https://github.com/LostGate/mensyn"');
    expect(text).toContain('"$site.git"');
    expect(text).toContain('"https://raw.githubusercontent.com/LostGate/mensyn/main"');
    expect(text).not.toMatch(/MENSYN_OWNER|MENSYN_URL/);
  });
});

describe.runIf(win)("get-mensyn.ps1", () => {
  it("stops with a clear reason when the repository address does not answer", () => {
    const missing = temp("mensyn-get-missing-");
    const r = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Content -Raw -Encoding UTF8 '${join(SCRIPTS, "get-mensyn.ps1")}' | Invoke-Expression`,
      ],
      {
        encoding: "utf8",
        windowsHide: true,
        env: {
          ...process.env,
          MENSYN_REPO: "",
          MENSYN_ROOT: "",
          // Ağsız deneme: yayımlanmamış depo gibi yanıt vermeyen ham adres.
          MENSYN_RAW: `file:///${missing.replaceAll("\\", "/")}`,
        },
      },
    );
    expect(r.stdout).toMatch(/Mensyn deposuna ulaşılamadı: file:\/\/\/.*\/scripts\/setup\.ps1/);
    expect(r.stdout).toMatch(/henüz yayımlanmamış, adres yanlış ya da internet bağlantısı yok/);
    expect(r.stdout).toContain("Depo: https://github.com/LostGate/mensyn");
    expect(r.stdout).toMatch(/MENSYN_REPO/);
  });
});
