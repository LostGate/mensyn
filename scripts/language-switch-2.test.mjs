// İkinci dil geçişi: küçük bir kökte uygula + birebir geri al (worktree, junction, hafıza, bekçi, oturum kopyası).
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  apply,
  classifyHolders,
  finalCheck,
  mapPath,
  mapText,
  ownDirs,
  plan,
  rollback,
  worktreesOf,
} from "./language-switch-2.mjs";

const roots = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const git = (cwd, ...a) =>
  execFileSync("git", a, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
function repo(p, files) {
  mkdirSync(p, { recursive: true });
  git(p, "init", "-q", "-b", "main");
  git(p, "config", "user.email", "t@t");
  git(p, "config", "user.name", "t");
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(dirname(join(p, f)), { recursive: true });
    writeFileSync(join(p, f), c);
  }
  git(p, "add", "-A");
  git(p, "commit", "-q", "-m", "init");
}
const link = (p, t) => {
  mkdirSync(dirname(p), { recursive: true });
  symlinkSync(t, p, process.platform === "win32" ? "junction" : "dir");
};

/** Kök: sistem (+worktree, junction), bir proje (+worktree), beyin (+projects junction), Claude oturum klasörü. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ls2-"));
  roots.push(root);
  const sys = join(root, "sistem");
  repo(sys, {
    "packages/shared/a.txt": "a",
    ".hafiza/durum.md": "d",
    ".gitignore": "node_modules/\n",
  });
  link(join(sys, "node_modules", "@workspace", "shared"), join(sys, "packages", "shared"));
  git(
    sys,
    "worktree",
    "add",
    "-q",
    "-b",
    "calisan1/x",
    join(root, ".calisma", "calisan1", "sistem"),
  );
  const wt = join(root, ".calisma", "calisan1", "sistem");
  link(join(wt, "node_modules", "@workspace", "shared"), join(wt, "packages", "shared"));
  const pr = join(root, "projeler", "kol");
  repo(pr, { ".hafiza/durum.md": "durum", ".hafiza/kararlar.md": "k", "cad/a.txt": "x" });
  writeFileSync(join(pr, ".hafiza", "sohbet-ozeti.md"), "izlenmeyen");
  writeFileSync(join(pr, ".hafiza", "kararlar.md"), "k + commitlenmemiş değişiklik"); // izli ve değişmiş
  git(pr, "worktree", "add", "-q", "-b", "calisan2/y", join(root, ".calisma", "calisan2", "kol"));
  const kn = join(root, "data", "knowledge");
  repo(kn, { "README.md": "Knowledge base.\n" });
  link(join(kn, "projects", "kol"), join(pr, ".hafiza"));
  mkdirSync(join(root, "depo", "kol"), { recursive: true });
  mkdirSync(join(root, "merkez"));
  writeFileSync(join(root, "dil-gecisi-1.json"), "{}");
  const claude = join(root, "claude-projects");
  mkdirSync(
    join(claude, `${join(root, "sistem", "apps", "coordinator").replace(/[^a-zA-Z0-9]/g, "-")}`),
    { recursive: true },
  );
  writeFileSync(join(claude, readdirSync(claude)[0], "s.jsonl"), "{}");
  return { root, sys, wt, pr, kn, claude };
}

/** Karşılaştırma için durum: klasörler, HEAD'ler, worktree yolları, junction hedefleri. */
function snapshot(root) {
  const out = [];
  const walk = (d, rel, depth) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (e.name === ".git" || e.name === "claude-projects") continue;
      const p = join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      const st = lstatSync(p);
      if (st.isSymbolicLink())
        out.push(`L ${r} -> ${resolve(dirname(p), readlinkSync(p)).slice(root.length)}`);
      else if (st.isDirectory()) {
        out.push(`D ${r}`);
        if (depth > 0) walk(p, r, depth - 1);
      } else out.push(`F ${r} ${readFileSync(p, "utf8").length}`);
    }
  };
  walk(root, "", 6);
  return out;
}

describe("language-switch-2", () => {
  it("yol eşlemesi: kök, worktree içi sistem, hafıza dosyası", () => {
    const r = resolve("C:/W");
    expect(mapPath(join(r, "sistem", "apps"), r)).toBe(join(r, "system", "apps"));
    expect(mapPath(join(r, ".calisma", "calisan1", "sistem", "x"), r)).toBe(
      join(r, ".worktrees", "calisan1", "system", "x"),
    );
    expect(mapPath(join(r, ".calisma", "_teslim", "sistem-calisan6-a"), r)).toBe(
      join(r, ".worktrees", "_teslim", "system-calisan6-a"),
    );
    expect(mapPath(join(r, "projeler", "kol", ".hafiza", "durum.md"), r)).toBe(
      join(r, "projects", "kol", ".memory", "status.md"),
    );
    expect(mapPath(join(r, "data", "temp"), r)).toBe(join(r, "data", "temp"));
    expect(mapPath("D:\\x\\sistem", r)).toBe("D:\\x\\sistem");
    expect(mapText(`-File "${join(r, "sistem", "scripts", "start.ps1")}" -Sessiz`, r)).toBe(
      `-File "${join(r, "system", "scripts", "start.ps1")}" -Sessiz`,
    );
  });

  it("klasörü tutanları sınıflar: Workspace'in kendi süreci kapatılır, başkasınınki ön denetimi durdurur", () => {
    const r = resolve("C:/W");
    const S = join(r, "sistem");
    const node = (pid, cmd) => ({
      pid,
      name: "node.exe",
      exe: "C:/Program Files/nodejs/node.exe",
      cmd,
    });
    const rows = [
      // run-2'deki yetim terminal sunucusu: exe sistem dışında, çalışma dizini ve komut satırı sistem
      {
        ...node(
          19524,
          `node --import tsx ${join(S, "apps", "coordinator", "src", "terminaller.ts")}`,
        ),
        cwd: `${join(S, "apps", "coordinator")}${sep}`,
        reasons: ["cwd", "cmd"],
        ancestors: [],
      },
      // onun conhost'u: yalnız çalışma dizini, atası sunucu
      {
        pid: 5940,
        name: "conhost.exe",
        exe: "C:/Windows/System32/conhost.exe",
        cwd: join(S, "apps"),
        reasons: ["cwd"],
        ancestors: [node(19524, `node ${join(S, "x.ts")}`)],
      },
      // baslat'ın ayrık cmd'si: atasız, yalnız çalışma dizini
      {
        pid: 13748,
        name: "cmd.exe",
        exe: "C:/Windows/System32/cmd.exe",
        cmd: "cmd /c npm run start",
        cwd: S,
        reasons: ["cwd"],
        ancestors: [],
      },
      // worktree'den açılmış önizleme electron'u
      {
        pid: 7,
        name: "electron.exe",
        exe: join(
          r,
          ".calisma",
          "calisan1",
          "sistem",
          "node_modules",
          "electron",
          "dist",
          "electron.exe",
        ),
        reasons: ["exe"],
        ancestors: [],
      },
      // Yöneticinin VS Code terminali sistem'de: atası Code.exe
      {
        pid: 8,
        name: "powershell.exe",
        exe: "C:/Windows/powershell.exe",
        cmd: "powershell",
        cwd: S,
        reasons: ["cwd"],
        ancestors: [{ pid: 9, name: "Code.exe", exe: "C:/VS/Code.exe", cmd: "Code.exe" }],
      },
      // yalnız komut satırında anılan (sistem-yedek değil, sistem): taşımayı engellemez
      { ...node(10, `node ${join(S, "a.mjs")}`), cwd: r, reasons: ["cmd"], ancestors: [] },
      // sistem-yedek sistem sayılmaz
      {
        pid: 11,
        name: "cmd.exe",
        exe: "C:/Windows/cmd.exe",
        cmd: `cmd /c ${S}-yedek${sep}a.cmd`,
        cwd: join(r, "projeler", "x"),
        reasons: ["cwd"],
        ancestors: [
          { pid: 12, name: "explorer.exe", exe: "C:/Windows/explorer.exe", cmd: "explorer" },
        ],
      },
    ];
    const c = Object.fromEntries(classifyHolders(rows, ownDirs(r)).map((h) => [h.pid, h]));
    expect(c[19524]).toMatchObject({ own: true, blocking: true });
    expect(c[5940]).toMatchObject({ own: true, blocking: true });
    expect(c[13748]).toMatchObject({ own: true, blocking: true });
    expect(c[7]).toMatchObject({ own: true, blocking: true });
    expect(c[8]).toMatchObject({ own: false, blocking: true });
    expect(c[10]).toMatchObject({ own: true, blocking: false });
    expect(c[11]).toMatchObject({ own: false, blocking: true });
  });

  it("uygular, son denetim temiz; geri alma birebir eski hâle döndürür", () => {
    const f = fixture();
    const before = snapshot(f.root);
    const heads = [f.sys, f.wt, f.pr, f.kn].map((d) => git(d, "rev-parse", "HEAD"));
    const p = plan({ root: f.root, claudeHome: f.claude, registry: false, processCheck: false });
    expect(p.errors).toEqual([]);
    expect(p.worktrees).toHaveLength(2);
    const logPath = apply(p, {});
    const R = (...a) => join(f.root, ...a);
    // taşımalar ve bekçiler
    for (const d of ["system", "projects", ".worktrees", "backup"])
      expect(existsSync(R(d))).toBe(true);
    for (const g of ["sistem", "projeler", ".calisma"]) expect(lstatSync(R(g)).isFile()).toBe(true);
    expect(existsSync(R("merkez"))).toBe(false);
    expect(existsSync(R(".worktrees", "calisan1", "system"))).toBe(true);
    // worktree bağları iki yönde
    expect(git(R(".worktrees", "calisan1", "system"), "status", "--porcelain")).toBe("");
    expect(worktreesOf(R("system")).map((w) => w.path)).toEqual([
      R(".worktrees", "calisan1", "system"),
    ]);
    expect(worktreesOf(R("projects", "kol"))[0]).toMatchObject({
      path: R(".worktrees", "calisan2", "kol"),
      prunable: false,
    });
    // junction'lar yeni hedefte
    expect(resolve(readlinkSync(R("system", "node_modules", "@workspace", "shared")))).toBe(
      R("system", "packages", "shared"),
    );
    expect(
      resolve(
        readlinkSync(R(".worktrees", "calisan1", "system", "node_modules", "@workspace", "shared")),
      ),
    ).toBe(R(".worktrees", "calisan1", "system", "packages", "shared"));
    expect(resolve(readlinkSync(R("data", "knowledge", "projects", "kol")))).toBe(
      R("projects", "kol", ".memory"),
    );
    // hafıza: git mv + commit, izlenmeyen dosya da yeni adla
    expect(readdirSync(R("projects", "kol", ".memory")).sort()).toEqual([
      "chat-summary.md",
      "decisions.md",
      "status.md",
    ]);
    expect(
      git(R("projects", "kol"), "status", "--porcelain")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .sort(),
    ).toEqual(["?? .memory/chat-summary.md", "M .memory/decisions.md"]);
    expect(git(R("projects", "kol"), "log", "-1", "--format=%s")).toBe(
      "Rename memory folder to English",
    );
    // oturum geçmişi kopyası ve eski günlük
    expect(readdirSync(f.claude).some((d) => d.endsWith("-system-apps-coordinator"))).toBe(true);
    expect(
      existsSync(R("data", "migrations", "language-switch", "first-pass", "dil-gecisi-1.json")),
    ).toBe(true);
    expect(finalCheck(f.root)).toEqual([]);

    rollback(logPath, { processCheck: false });
    expect(snapshot(f.root).filter((s) => !s.includes("data/migrations"))).toEqual(before);
    expect([f.sys, f.wt, f.pr, f.kn].map((d) => git(d, "rev-parse", "HEAD"))).toEqual(heads);
    expect(worktreesOf(f.sys).map((w) => w.path)).toEqual([f.wt]);
    expect(git(f.wt, "status", "--porcelain")).toBe("");
    expect(worktreesOf(f.pr)[0]).toMatchObject({
      path: join(f.root, ".calisma", "calisan2", "kol"),
      prunable: false,
    });
    expect(readdirSync(f.claude)).toHaveLength(1);
    expect(
      git(f.pr, "status", "--porcelain")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .sort(),
    ).toEqual(["?? .hafiza/sohbet-ozeti.md", "M .hafiza/kararlar.md"]);
  });

  it("hata olursa yapılanları kendiliğinden geri alır", () => {
    const f = fixture();
    const before = snapshot(f.root);
    const p = plan({ root: f.root, claudeHome: f.claude, registry: false, processCheck: false });
    // bekçi adımında çakışma: taşımadan sonra 'sistem' adını işgal eden klasör
    p.moves.push({ from: join(f.root, "yok-klasor"), to: join(f.root, "yok-hedef") });
    expect(() => apply(p, {})).toThrow();
    expect(snapshot(f.root).filter((s) => !s.includes("migrations"))).toEqual(
      before.filter((s) => !s.includes("migrations")),
    );
  });
});
