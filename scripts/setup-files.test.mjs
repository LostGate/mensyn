// Kurulum: dosya adımı (setup-files.mjs) ve setup.ps1'in uçtan uca tekrar güvenliği.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { setupSchema } from "../packages/shared/src/kurulum";
import {
  envFromExample,
  ensureFiles,
  initialSetup,
  layout,
  pickPort,
  PROFILE_FILE,
} from "./setup-files.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const roots = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
function temp(prefix = "kurulum-") {
  const d = mkdtempSync(join(tmpdir(), prefix));
  roots.push(d);
  return d;
}
/** Sistem klasörü: gerçek .env.example ile. */
function fakeSystem(root, name = "system") {
  const system = join(root, name);
  mkdirSync(system, { recursive: true });
  cpSync(join(repo, ".env.example"), join(system, ".env.example"));
  return system;
}
const templates = join(repo, "scripts", "setup-templates");

describe("layout", () => {
  it("boş kök yeni düzen, eski düzen (veri\\ ya da sistem\\) sürer", () => {
    const has = (set) => (p) => set.some((s) => p.endsWith(s));
    expect(layout("D:\\W", has([])).system).toBe(join("D:\\W", "system"));
    expect(layout("D:\\W", has([])).legacy).toBe(false);
    expect(layout("D:\\W", has(["veri"])).data).toBe(join("D:\\W", "veri"));
    expect(layout("D:\\W", has(["sistem"])).legacy).toBe(true);
    expect(layout("D:\\W", has(["data", "veri"])).legacy).toBe(false);
  });
});

describe("envFromExample", () => {
  it("örnek kök ve veri yolları kurulum köküne, port verilene çevrilir", () => {
    const example = readFileSync(join(repo, ".env.example"), "utf8");
    const env = envFromExample(example, {
      root: "D:\\Deneme\\",
      data: "D:\\Deneme\\data",
      port: 4190,
    });
    expect(env).toContain("WORKSPACE_ROOT=D:\\Deneme\n");
    expect(env).toContain("DB_PATH=D:\\Deneme\\data\\workspace.db");
    expect(env).toContain("LOG_DIR=D:\\Deneme\\data\\logs");
    expect(env).toMatch(/^WEB_PORT=4190$/m);
    expect(env).not.toContain("C:\\Workspace");
  });
  it("kök C:\\Workspace altındaysa yollar bir kez değişir", () => {
    const example = readFileSync(join(repo, ".env.example"), "utf8");
    const root = "C:\\Workspace\\data\\temp\\deneme\\Workspace";
    const env = envFromExample(example, { root, data: `${root}\\data` });
    expect(env).toContain(`WORKSPACE_ROOT=${root}\n`);
    expect(env).toContain(`DB_PATH=${root}\\data\\workspace.db\n`);
    expect(env).toContain(`LOG_DIR=${root}\\data\\logs`);
    expect(envFromExample(example, { root: "C:\\Workspace", data: "C:\\Workspace\\data" })).toBe(
      example,
    );
  });
  it("eski düzende veri klasörü korunur", () => {
    const env = envFromExample("DB_PATH=C:\\Workspace\\data\\workspace.db\n", {
      root: "E:\\W",
      data: "E:\\W\\veri",
    });
    expect(env).toBe("DB_PATH=E:\\W\\veri\\workspace.db\n");
  });
});

describe("initialSetup", () => {
  it("şemadan geçer, profil adı ve kök yazılı", () => {
    const s = setupSchema.parse(initialSetup({ root: "D:\\W\\", name: " Ada ", lang: "en" }));
    expect(s.durum).toBe("kurulmadi");
    expect(s.kullanici.ad).toBe("Ada");
    expect(s.dil).toBe("en");
    expect(s.yollar).toMatchObject({ kok: "D:\\W", profil: PROFILE_FILE });
  });
  it("ad verilmezse kullanıcı alanı yazılmaz (varsayılan ad)", () => {
    const raw = initialSetup({ root: "D:\\W" });
    expect(raw.kullanici).toBeUndefined();
    expect(raw.dil).toBe("tr");
  });
});

describe("ensureFiles", () => {
  it("ilk çalıştırma yazar, ikincisi hiçbir şeye dokunmaz", () => {
    const root = temp();
    const system = fakeSystem(root);
    const first = ensureFiles({
      root,
      system,
      templates,
      name: "Ada",
      port: 4190,
      lang: "tr",
      gitLayer: false,
    });
    expect(first.kept).toEqual([]);
    const envPath = join(root, "data", "config", ".env");
    expect(first.written).toContain(envPath);
    expect(existsSync(join(system, ".env"))).toBe(false);
    for (const f of ["README.md", "mensyn.lock.json", "plugins", "overrides"])
      expect(existsSync(join(root, "extensions", f))).toBe(true);
    expect(JSON.parse(readFileSync(join(root, "extensions", "mensyn.lock.json"), "utf8"))).toEqual({
      version: 1,
      plugins: [],
    });
    const setupPath = join(root, "data", "setup.json");
    expect(existsSync(setupPath)).toBe(true);
    expect(JSON.parse(readFileSync(setupPath, "utf8")).kullanici.ad).toBe("Ada");
    expect(JSON.parse(readFileSync(setupPath, "utf8")).mode).toBe("user");
    expect(readFileSync(join(root, "data", PROFILE_FILE), "utf8")).toContain("Ad: Ada");
    expect(existsSync(join(root, "data", "references", "INDEX.md"))).toBe(true);
    for (const d of ["temp", "outputs", "logs", "backups"])
      expect(existsSync(join(root, "data", d))).toBe(true);
    expect(existsSync(join(root, "projects"))).toBe(true);
    expect(readFileSync(envPath, "utf8")).toContain(`DB_PATH=${join(root, "data")}\\workspace.db`);

    // Kullanıcı ayarı değiştirdi; ikinci kurulum ezmemeli.
    writeFileSync(envPath, "WEB_PORT=5000\n");
    writeFileSync(setupPath, '{"durum":"hazir"}');
    const second = ensureFiles({
      root,
      system,
      templates,
      name: "Başka",
      port: 4100,
      gitLayer: false,
    });
    expect(second.written).toEqual([]);
    expect(readFileSync(envPath, "utf8")).toBe("WEB_PORT=5000\n");
    expect(readFileSync(setupPath, "utf8")).toBe('{"durum":"hazir"}');
  });

  it("taşınmamış kurulumda system\\.env korunur, yenisi yazılmaz", () => {
    const root = temp();
    const system = fakeSystem(root);
    mkdirSync(join(root, "data"));
    writeFileSync(join(system, ".env"), "WEB_PORT=5000\n");
    const r = ensureFiles({ root, system, templates, gitLayer: false });
    expect(r.kept).toContain(join(system, ".env"));
    expect(existsSync(join(root, "data", "config", ".env"))).toBe(false);
  });

  it("eski düzende (veri\\) eski adlar ve kurulum.json korunur", () => {
    const root = temp();
    const system = fakeSystem(root, "sistem");
    mkdirSync(join(root, "veri"));
    writeFileSync(join(root, "veri", "kurulum.json"), "{}");
    const r = ensureFiles({ root, system, templates, gitLayer: false });
    expect(r.data).toBe(join(root, "veri"));
    expect(existsSync(join(root, "veri", "config", ".env"))).toBe(true);
    expect(r.kept).toContain(join(root, "veri", "kurulum.json"));
    expect(existsSync(join(root, "veri", "setup.json"))).toBe(false);
    expect(existsSync(join(root, "data"))).toBe(false);
  });

  it("büro sürümü rapor klasörünü açar", () => {
    const root = temp();
    const system = fakeSystem(root);
    ensureFiles({ root, system, templates, kind: "buro", gitLayer: false });
    expect(existsSync(join(root, "Raporlar"))).toBe(true);
  });
});

describe("pickPort", () => {
  it("tercih edilen çift doluysa 10 ileri gider", async () => {
    const busy = new Set([4100, 4111]);
    expect(await pickPort(4100, async (p) => !busy.has(p))).toBe(4120);
  });
  it("gerçek dolu port atlanır", async () => {
    const srv = createServer();
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const port = srv.address().port;
    try {
      expect(await pickPort(port)).not.toBe(port);
    } finally {
      srv.close();
    }
  });
});

describe("setup.ps1 → setup-files.mjs bağlantısı", () => {
  it("en düşük Claude sürümü kaynaktan okunabilir (setup.ps1 kalıbı)", () => {
    const exe = readFileSync(join(repo, "apps", "coordinator", "src", "claude", "exe.ts"), "utf8");
    expect(exe).toMatch(/MIN_CLAUDE_VERSION\s*=\s*"\d+\.\d+\.\d+"/);
  });
  it("npm run setup ve paket girişi setup.ps1'i çağırır", () => {
    const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
    expect(pkg.scripts.setup).toContain("scripts/setup.ps1");
    const wrapper = readFileSync(
      join(repo, "scripts", "temiz-kurulum", "paket", "install.ps1"),
      "utf8",
    );
    expect(wrapper).toContain("sistem\\scripts\\setup.ps1");
  });
});

// Uçtan uca: küçük sahte kaynakla (paket gibi, .git'siz) iki kez; npm ci ve derleme atlanır.
describe.runIf(process.platform === "win32")("setup.ps1 tekrar güvenli", () => {
  function runSetup(source, root, extra = []) {
    return spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        join(source, "scripts", "setup.ps1"),
        "-Source",
        source,
        "-Root",
        root,
        "-Sessiz",
        "-OnkosulYok",
        "-BagimlilikYok",
        "-GirisYok",
        "-KisayolYok",
        "-BaslatmaYok",
        ...extra,
      ],
      { encoding: "utf8", windowsHide: true, timeout: 120_000 },
    );
  }
  function fakeSource() {
    const source = join(temp("kurulum-kaynak-"), "sistem");
    for (const f of [
      ".env.example",
      ".gitignore",
      "package.json",
      "scripts/setup.ps1",
      "scripts/setup-files.mjs",
      "scripts/layer-setup.mjs",
      "packages/shared/src/yerlesim.mjs",
      "packages/shared/src/main-module.mjs",
      "scripts/setup-templates/owner-profile.md",
      "scripts/setup-templates/referanslar/INDEX.md",
    ]) {
      mkdirSync(dirname(join(source, f)), { recursive: true });
      cpSync(join(repo, f), join(source, f));
    }
    writeFileSync(join(source, "SURUM.txt"), "deneme-1\n");
    return source;
  }

  it(
    "ilk çalıştırma kurar, ikincisi atlar ve kullanıcı dosyalarını korur",
    { timeout: 240_000 },
    () => {
      const source = fakeSource();
      const root = join(temp(), "Workspace");
      const first = runSetup(source, root, ["-Ad", "Ada", "-Port", "4190"]);
      expect(first.status, first.stdout + first.stderr).toBe(0);
      const system = join(root, "system");
      const git = (...a) =>
        execFileSync("git", ["-C", system, ...a], { encoding: "utf8", windowsHide: true }).trim();
      expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
      expect(git("rev-list", "--count", "HEAD")).toBe("1");
      expect(git("status", "--porcelain")).toBe(""); // .env git dışı
      expect(JSON.parse(readFileSync(join(root, "data", "setup.json"), "utf8")).kullanici.ad).toBe(
        "Ada",
      );
      const envPath = join(root, "data", "config", ".env");
      expect(readFileSync(envPath, "utf8")).toMatch(/^WEB_PORT=\d+$/m);
      expect(existsSync(join(system, ".env"))).toBe(false);
      expect(existsSync(join(root, "sistem"))).toBe(false);
      expect(existsSync(join(root, "extensions", ".git"))).toBe(true);
      expect(JSON.parse(readFileSync(join(root, "data", "setup.json"), "utf8")).mode).toBe("user");

      writeFileSync(envPath, readFileSync(envPath, "utf8") + "# kullanici\n");
      const second = runSetup(source, root);
      expect(second.status, second.stdout + second.stderr).toBe(0);
      expect(second.stdout).toContain("kopyalama atlandı");
      expect(git("rev-list", "--count", "HEAD")).toBe("1");
      expect(readFileSync(envPath, "utf8")).toContain("# kullanici");
      const logs = readdirSync(join(root, "data", "logs")).filter((f) => /^setup-.*\.log$/.test(f));
      expect(logs.length).toBeGreaterThanOrEqual(1);
    },
  );

  it("Masaüstü altına kurulmaz", () => {
    const source = fakeSource();
    const desktop = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
      { encoding: "utf8", windowsHide: true },
    ).trim();
    const r = runSetup(source, join(desktop, "ws-kurulum-deneme-olmamali"));
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("Masaüstü");
    expect(existsSync(join(desktop, "ws-kurulum-deneme-olmamali"))).toBe(false);
  });
});

describe("Electron ikilisi", () => {
  // npm ci, kilit dosyasında hasInstallScript işaretsiz paketin postinstall'ını çalıştırmaz: electron.exe
  // inmez ve masaüstü uygulaması açılmaz (2026-12-05 boş makine denemesi).
  it("kilit dosyası işaretsizken kurulum ve güncelleme install.js'i kendisi çalıştırır", () => {
    const lock = JSON.parse(readFileSync(join(repo, "package-lock.json"), "utf8"));
    const electron = lock.packages["node_modules/electron"];
    expect(electron).toBeTruthy();
    if (electron.hasInstallScript) return;
    const step = String.raw`node_modules\electron\install.js`;
    expect(readFileSync(join(repo, "scripts", "setup.ps1"), "utf8")).toContain(step);
    expect(
      readFileSync(join(repo, "scripts", "temiz-kurulum", "paket", "update.ps1"), "utf8"),
    ).toContain(step);
  });
});
