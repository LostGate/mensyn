// Güncellemenin bağımlılık adımı (scripts/deps-install.ps1, yalnız Windows), gerçek npm ile.
// 2026-12-10: electron sürümü değişen güncelleme, masaüstü uygulaması açıkken npm install'da EBUSY ile
// düşüp geri alındı. Burada küçük bir workspace deposunda sahte `electron` paketinin dosyası kilitli
// tutulur (açık uygulama taklidi): servis bağımlılıkları kurulmalı, masaüstü adımı ertelenmeli, kilit
// kalkınca tamamlanmalı; tamamlanamazsa eski ikili yerinde kalmalı.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  readFileSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { repoRoot } from "./env";

const run = process.platform === "win32";
const scriptFile = join(repoRoot, "scripts", "deps-install.ps1");

describe("güncelleme betikleri bağımlılık adımı (metin)", () => {
  it("live-update.ps1 ve update.ps1 npm install'ı doğrudan değil Invoke-DepsInstall ile çağırır", () => {
    for (const name of ["live-update.ps1", "update.ps1"]) {
      const s = readFileSync(join(repoRoot, "scripts", name), "utf8");
      expect(s, name).toContain('. (Join-Path $PSScriptRoot "deps-install.ps1")');
      expect(s, name).toContain("Invoke-DepsInstall $root $log");
      expect(s, name).not.toMatch(/cmd\.exe \/c "npm install/);
      expect(s, name).toContain("$DesktopDeferredNote");
    }
  });

  it("electron tam sürüme sabit ve kökte kurulur (SAC: 44.12.2 engellendi, 2026-12-11)", () => {
    const desktop = JSON.parse(
      readFileSync(join(repoRoot, "apps", "desktop", "package.json"), "utf8"),
    );
    const wanted: string = desktop.devDependencies.electron;
    // Aralık yok: yeni Electron ikilisi Akıllı Uygulama Denetimi açık makinede denenmeden gelmesin.
    expect(wanted).toMatch(/^\d+\.\d+\.\d+$/);
    const lock = JSON.parse(readFileSync(join(repoRoot, "package-lock.json"), "utf8"));
    // Kısayol, deps-install.ps1 ve masaüstü güncellemesi kökteki node_modules\electron'u kullanır.
    expect(lock.packages["node_modules/electron"]?.version).toBe(wanted);
    expect(lock.packages["apps/desktop/node_modules/electron"]).toBeUndefined();
  });

  it("masaüstü uygulamasını kapatan ya da öne getiren komut yok", () => {
    for (const name of ["deps-install.ps1", "desktop-deps.ps1"]) {
      const s = readFileSync(join(repoRoot, "scripts", name), "utf8");
      expect(s, name).not.toMatch(
        /Stop-Process|taskkill|CloseMainWindow|SetForegroundWindow|Start-Process/i,
      );
    }
  });

  it("kayıt notu arayüzün tanıdığı işareti taşır", () => {
    const s = readFileSync(scriptFile, "utf8");
    expect(s).toContain("(masaustu-ertelendi)");
  });
});

describe.skipIf(!run)("deps-install.ps1 (geçici workspace deposunda, gerçek npm)", () => {
  const base = mkdtempSync(join(tmpdir(), "deps-install-"));
  const root = join(base, "system");
  const log = join(base, "update.log");
  const children: ChildProcess[] = [];
  afterAll(() => {
    for (const c of children) c.kill();
    rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const npm = (cwd: string, ...a: string[]) =>
    execFileSync("cmd.exe", ["/c", "npm", ...a, "--no-audit", "--no-fund"], {
      cwd,
      windowsHide: true,
      stdio: "pipe",
    }).toString();

  /** Sahte paket tarball'ı: `<base>\vendor\<ad>-<sürüm>.tgz`. */
  const vendor = join(base, "vendor");
  mkdirSync(vendor);
  const pack = (name: string, version: string, files: Record<string, string>) => {
    const dir = join(base, "src", `${name}-${version}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name, version }));
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(join(dir, rel, ".."), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    npm(dir, "pack", "--pack-destination", vendor);
  };
  const electron = (version: string, installExit = 0) =>
    pack("electron", version, {
      "install.js": `process.exit(${installExit});\n`,
      "dist/electron.exe": version,
      "dist/extra.dat": version,
      "dist/resources/default_app.asar": version,
    });
  electron("1.0.0");
  electron("2.0.0");
  electron("3.0.0", 1); // ikilisi "indirilemeyen" sürüm
  pack("svcdep", "1.0.0", { "index.js": "" });
  pack("svcdep", "2.0.0", { "index.js": "" });
  pack("svcdep", "3.0.0", { "index.js": "" });

  /** Depo durumunu verilen sürümlere çevirir (güncellemenin getirdiği package.json + kilit dosyası). */
  const manifests = (dir: string, v: string) => {
    mkdirSync(join(dir, "apps", "desktop"), { recursive: true });
    mkdirSync(join(dir, "apps", "svc"), { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ name: "r", private: true, workspaces: ["apps/*"] }),
    );
    writeFileSync(
      join(dir, "apps", "desktop", "package.json"),
      JSON.stringify({
        name: "desktop",
        version: "1.0.0",
        devDependencies: { electron: `file:../../../vendor/electron-${v}.tgz` },
      }),
    );
    writeFileSync(
      join(dir, "apps", "svc", "package.json"),
      JSON.stringify({
        name: "svc",
        version: "1.0.0",
        dependencies: { svcdep: `file:../../../vendor/svcdep-${v}.tgz` },
      }),
    );
  };
  /** Hedef kilit dosyası ayrı klasörde üretilir (node_modules'a dokunmadan), sonra depoya kopyalanır. */
  const switchTo = (v: string) => {
    const stage = join(base, `stage-${v}`);
    manifests(stage, v);
    npm(stage, "install", "--package-lock-only");
    manifests(root, v);
    cpSync(join(stage, "package-lock.json"), join(root, "package-lock.json"));
    return readFileSync(join(root, "package-lock.json"), "utf8");
  };

  const ps = (commands: string) =>
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        // Makinenin Akıllı Uygulama Denetimi durumu testi etkilemesin: varsayılan kapalı (testler ezer).
        `$ErrorActionPreference = 'Stop'; . '${scriptFile}'; function Get-SmartAppControlState { 0 }; ${commands}`,
      ],
      { windowsHide: true },
    )
      .toString()
      .trim();

  /** Açık masaüstü uygulaması taklidi: dosyayı başka süreçte açık tutar; dönen işlev bırakır. */
  const hold = async (rel: string) => {
    const file = join(root, "node_modules", "electron", "dist", rel);
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `$f = [IO.File]::Open('${file}', 'Open', 'Read', 'Read'); Write-Output hazir; [Console]::In.ReadLine() | Out-Null; $f.Close()`,
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    );
    children.push(child);
    await new Promise<void>((resolve, reject) => {
      child.stdout!.on("data", (d: Buffer) => d.toString().includes("hazir") && resolve());
      child.on("exit", () => reject(new Error("kilit süreci erken kapandı")));
    });
    return () =>
      new Promise<void>((resolve) => {
        child.removeAllListeners("exit");
        child.on("exit", () => resolve());
        child.stdin!.end("\n");
      });
  };

  const installed = (name: string) =>
    JSON.parse(readFileSync(join(root, "node_modules", name, "package.json"), "utf8")).version;
  const exe = () =>
    readFileSync(join(root, "node_modules", "electron", "dist", "electron.exe"), "utf8");
  const pendingFile = join(root, "scripts", ".desktop-pending.json");
  // Canlıdaki durum: workspace bağlantıları kökün diskteki yazımından farklı yazımla kurulmuş
  // (`C:/Workspace/…` bağlantı, `C:/workspace/…` klasör) ve betik kökü başka yazımla alıyor. Süzgeçli
  // npm kurulumu bu bağlantılarla "Cannot read properties of null (reading 'location')" ile çöküyordu.
  const psRoot = join(dirname(base), basename(base).toUpperCase(), "system");

  mkdirSync(join(root, "scripts"), { recursive: true });
  manifests(root, "1.0.0");
  npm(root, "install");

  const links = ["desktop", "svc"].map((name) => join(root, "node_modules", name));
  for (const link of links) {
    rmdirSync(link);
    symlinkSync(join(psRoot, "apps", basename(link)), link, "junction");
  }

  it("masaüstü paketi dışındaki workspace'leri bulur", () => {
    expect(psRoot).not.toBe(root);
    expect(ps(`(Get-ServiceWorkspaces '${psRoot}') -join ','`)).toBe("apps/svc");
    expect(ps(`(Get-ServiceWorkspaces '${repoRoot}') -contains 'apps/desktop'`)).toBe("False");
    expect(ps(`(Get-ServiceWorkspaces '${repoRoot}') -contains 'apps/coordinator'`)).toBe("True");
  });

  it("kilitli electron dosyasında güncelleme düşmez: servis bağımlılıkları kurulur, masaüstü ertelenir, kilit kalkınca tamamlanır", async () => {
    expect([installed("electron"), installed("svcdep")]).toEqual(["1.0.0", "1.0.0"]);
    const lock = switchTo("2.0.0");

    // 1) Önceden görülmeyen kilit (npm EBUSY ile düşer): masaüstü paketi hariç yeniden denenir.
    let release = await hold("extra.dat");
    expect(ps(`Test-ElectronLocked '${psRoot}'`)).toBe("False");
    const first = JSON.parse(
      ps(`Invoke-DepsInstall '${psRoot}' '${log}' | ConvertTo-Json -Compress`),
    );
    expect(first.Deferred).toBe(true);
    expect(readFileSync(log, "utf8")).toMatch(/npm error code EBUSY/);
    expect([installed("electron"), installed("svcdep")]).toEqual(["1.0.0", "2.0.0"]);
    expect(exe()).toBe("1.0.0");
    expect(JSON.parse(readFileSync(pendingFile, "utf8")).log).toBe(log);
    // Bağlantılar kökün diskteki yazımına çevrildi (yoksa yukarıdaki süzgeçli kurulum çökerdi).
    for (const link of links) expect(readlinkSync(link)).toContain(base);
    expect(ps(`Repair-WorkspaceLinks '${psRoot}'`)).toBe("0");
    await release();

    // 2) Açık uygulamanın tuttuğu dosya (default_app.asar): npm'in düşeceği yola hiç girilmez.
    release = await hold("resources\\default_app.asar");
    expect(ps(`Test-ElectronLocked '${psRoot}'`)).toBe("True");
    const before = readFileSync(log, "utf8").length;
    const second = JSON.parse(
      ps(`Invoke-DepsInstall '${psRoot}' '${log}' | ConvertTo-Json -Compress`),
    );
    expect(second.Deferred).toBe(true);
    expect(second.Detail).toContain("1.0.0 -> 2.0.0");
    expect(readFileSync(log, "utf8").slice(before)).not.toMatch(/EBUSY/);
    // Uygulama açıkken tamamlama denemesi hiçbir şeye dokunmaz.
    expect(ps(`Complete-DesktopDeps '${psRoot}' '${log}'`)).toBe("locked");
    expect(exe()).toBe("1.0.0");
    expect(existsSync(pendingFile)).toBe(true);
    await release();

    // 3) Uygulama kapandı: ertelenen adım tamamlanır, kayıt kalkar.
    expect(ps(`Complete-DesktopDeps '${psRoot}' '${log}'`)).toBe("done");
    expect([installed("electron"), installed("svcdep")]).toEqual(["2.0.0", "2.0.0"]);
    expect(exe()).toBe("2.0.0");
    expect(existsSync(pendingFile)).toBe(false);
    expect(existsSync(join(root, "node_modules", ".electron-dist-prev"))).toBe(false);
    expect(ps(`Complete-DesktopDeps '${psRoot}' '${log}'`)).toBe("none");
    // Kilit dosyası hiçbir adımda değişmedi (ana checkout temiz kalır).
    expect(readFileSync(join(root, "package-lock.json"), "utf8")).toBe(lock);
  }, 300_000);

  it("tamamlama yarıda kalırsa eski ikili yerine konur, kayıt durur; kilit yokken normal kurulum hepsini kurar", () => {
    switchTo("3.0.0"); // install.js'i hata veren sürüm (ikili indirilemedi)
    ps(`Set-DesktopPending '${psRoot}' 'deneme' '${log}'`);
    expect(ps(`Complete-DesktopDeps '${psRoot}' '${log}'`)).toBe("failed");
    expect(exe()).toBe("2.0.0");
    expect(existsSync(pendingFile)).toBe(true);

    // Kilit yok, ikili "indirilemiyor": servisler güncel, masaüstü adımı ertelenmiş sayılır.
    const res = JSON.parse(
      ps(`Invoke-DepsInstall '${psRoot}' '${log}' | ConvertTo-Json -Compress`),
    );
    expect(res.Deferred).toBe(true);
    expect(installed("svcdep")).toBe("3.0.0");

    // Sağlam sürüme dönünce tek kurulumla biter, kayıt kalkar.
    switchTo("2.0.0");
    const ok = JSON.parse(ps(`Invoke-DepsInstall '${psRoot}' '${log}' | ConvertTo-Json -Compress`));
    expect(ok.Deferred).toBe(false);
    expect([installed("electron"), installed("svcdep")]).toEqual(["2.0.0", "2.0.0"]);
    expect(existsSync(pendingFile)).toBe(false);
  }, 300_000);

  it("Akıllı Uygulama Denetimi açıkken yeni electron açılmazsa eski ikili geri konur, 24 sa denenmez (2026-12-11)", () => {
    const sac = (starts: boolean) =>
      `function Get-SmartAppControlState { 1 }; function Test-ElectronStarts([string]$r) { $${starts} }; `;
    const pending = () => JSON.parse(readFileSync(pendingFile, "utf8"));
    // Önceki testin sonu: 2.0.0 kurulu, bekleyen kayıt yok.
    expect(exe()).toBe("2.0.0");

    // 1) SAC açık, uygulama kapalı, electron değişiyor: doğrudan kurulmaz, yedekli yola ertelenir.
    switchTo("1.0.0");
    const deferred = JSON.parse(
      ps(`${sac(true)}Invoke-DepsInstall '${psRoot}' '${log}' | ConvertTo-Json -Compress`),
    );
    expect(deferred.Deferred).toBe(true);
    expect(deferred.Detail).toContain("Uygulama Denetimi");
    expect(installed("svcdep")).toBe("1.0.0");
    expect(exe()).toBe("2.0.0");
    // Yeni ikili açılıyor: tamamlanır.
    expect(ps(`${sac(true)}Complete-DesktopDeps '${psRoot}' '${log}'`)).toBe("done");
    expect(exe()).toBe("1.0.0");
    expect(existsSync(pendingFile)).toBe(false);

    // 2) Yeni ikili SAC'a takılıyor: eski ikili geri konur, kayıt engellenen sürümü tutar.
    switchTo("2.0.0");
    expect(
      JSON.parse(
        ps(`${sac(false)}Invoke-DepsInstall '${psRoot}' '${log}' | ConvertTo-Json -Compress`),
      ).Deferred,
    ).toBe(true);
    expect(ps(`${sac(false)}Complete-DesktopDeps '${psRoot}' '${log}'`)).toBe("blocked");
    expect(exe()).toBe("1.0.0");
    expect(existsSync(join(root, "node_modules", ".electron-dist-prev"))).toBe(false);
    expect(pending().sacBlocked).toBe("2.0.0");
    expect(readFileSync(log, "utf8")).toMatch(
      /Akıllı Uygulama Denetimi yeni electron'u \(2\.0\.0\) engelledi/,
    );

    // 3) 24 sa dolmadan yeniden denenmez: hiçbir şeye dokunulmaz.
    const size = readFileSync(log, "utf8").length;
    expect(ps(`${sac(false)}Complete-DesktopDeps '${psRoot}' '${log}'`)).toBe("blocked");
    expect(readFileSync(log, "utf8").length).toBe(size);
    expect(exe()).toBe("1.0.0");
    // 24 sa geçince yeniden denenir (engellenmeye devam ediyor).
    writeFileSync(
      pendingFile,
      JSON.stringify({ ...pending(), time: new Date(Date.now() - 25 * 3_600_000).toISOString() }),
    );
    expect(ps(`${sac(false)}Complete-DesktopDeps '${psRoot}' '${log}'`)).not.toBe("blocked");
    expect(readFileSync(log, "utf8").length).toBeGreaterThan(size);
    expect(exe()).toBe("1.0.0");

    // 4) SAC kapalıyken açılış denemesi yapılmaz, eski davranış: kayıt temizlenir.
    switchTo("2.0.0");
    const off = JSON.parse(
      ps(`Invoke-DepsInstall '${psRoot}' '${log}' | ConvertTo-Json -Compress`),
    );
    expect(off.Deferred).toBe(false);
    expect(existsSync(pendingFile)).toBe(false);
  }, 300_000);

  it("kilit dışı npm hatası ertelenmez, güncelleme hata verir (geri alma yolu çalışır)", () => {
    manifests(root, "9.9.9"); // olmayan paket dosyası: npm ENOENT ile düşer
    expect(() => ps(`Invoke-DepsInstall '${psRoot}' '${log}'`)).toThrow();
    expect(existsSync(pendingFile)).toBe(false);
  });
});
