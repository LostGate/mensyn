// scripts/live-update.ps1 uçtan uca (yalnız Windows): elle çağrı kendini çağıranın ağacı dışında
// yeniden açar ve başlatan ağaç öldürülse de sürer; aynı anda ikinci çağrı kilitte bekleyip çıkar.
// Geçici "kök" (kirli git deposu) kullanılır: betik kirli kontrolünde durur, hiçbir servise dokunmaz.
import { execFileSync, spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { repoRoot } from "./env";

const run = process.platform === "win32";

const wait = async (condition: () => boolean, ms: number) => {
  const son = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > son) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 200));
  }
};

// Betik günlüğe yazarken dosyayı kısa süre kilitli tutar (Windows: EBUSY/EPERM/EACCES). Okuma kilit
// bırakılana kadar yeniden denenir; 10 sn içinde bırakılmazsa hata yükselir.
const readLocked = (f: string) => {
  const son = Date.now() + 10_000;
  for (;;) {
    try {
      return readFileSync(f, "utf8");
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (!["EBUSY", "EPERM", "EACCES"].includes(code) || Date.now() > son) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
};

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const killTree = (pid: number) => {
  try {
    execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {
    // zaten kapanmış
  }
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Kök yolunu komut satırında taşıyan süreçler: betiğin ayrık kopyaları, ayri-baslat'ın ara ve bekçi
// node süreçleri (spec JSON'unda yol `\\` ile kaçışlı). Hepsi testin açtığı ağaçtan gelir; sorguyu
// yapan powershell kendini dışarıda bırakır.
const processesInRoot = (root: string): { pid: number; komut: string }[] => {
  const paths = [root, root.replaceAll("\\", "\\\\")]
    .map((y) => `'${y.replaceAll("'", "''")}'`)
    .join(",");
  const ps =
    `$y = @(${paths}); Get-CimInstance Win32_Process | Where-Object { $c = $_.CommandLine; ` +
    `$_.ProcessId -ne $PID -and $c -and ($y | Where-Object { $c.Contains($_) }) } | ` +
    `ForEach-Object { "$($_.ProcessId)\`t$($_.CommandLine)" }`;
  try {
    const out = execFileSync("powershell.exe", ["-NoProfile", "-Command", ps], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 20_000,
    });
    return out
      .split(/\r?\n/)
      .filter(Boolean)
      .map((s) => ({ pid: Number(s.split("\t")[0]), komut: s.slice(s.indexOf("\t") + 1) }))
      .filter((p) => p.pid > 0);
  } catch {
    return [];
  }
};

// Windows'ta kökü tutan süreç (çalışma klasörü kökte olan bekçi, kapanmakta olan konsol, tarayıcı/AV
// taraması) kapanana kadar silme EPERM/EBUSY verir (2026-12-04 günlük tam test: canli-betik-* EPERM).
// Kilit bırakılana kadar yeniden denenir; arada kökteki artık süreçler kapatılır. Süre dolarsa hata,
// kökü hâlâ tutan süreçlerin listesiyle yükselir.
const deleteLockOnRelease = async (root: string, ms: number) => {
  const son = Date.now() + ms;
  for (let attempt = 0; ; attempt++) {
    try {
      rmSync(root, { recursive: true, force: true });
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (!["EBUSY", "EPERM", "EACCES", "ENOTEMPTY"].includes(code)) throw e;
      const remaining = processesInRoot(root);
      if (Date.now() > son) {
        const list =
          remaining.map((p) => `${p.pid} ${p.komut}`).join("\n") ||
          "(komut satırında kökü taşıyan süreç yok)";
        throw new Error(
          `${root} ${ms / 1000} sn içinde silinemedi (${code}). Kökü tutan olası süreçler:\n${list}`,
          {
            cause: e,
          },
        );
      }
      for (const p of remaining) killTree(p.pid);
      await sleep(Math.min(250 * 2 ** attempt, 2_000));
    }
  }
};

describe.skipIf(!run)("live-update.ps1 (geçici kökte)", () => {
  const root = mkdtempSync(join(tmpdir(), "canli-betik-"));
  const log = join(root, "logs", "update.log");
  const lines = () => (existsSync(log) ? readLocked(log).split(/\r?\n/).filter(Boolean) : []);
  const pidOf = (s: string) => Number(/\[canli (\d+)\]/.exec(s)?.[1]);
  // testin açtığı süreçler (başlatanlar, kilit tutucu, günlükte görülen ayrık kopyalar): kök silinmeden
  // önce kapanmaları beklenir, yoksa kök klasörü tutarlar (EPERM)
  const pids = new Set<number>();

  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "apps", "coordinator", "src"), { recursive: true });
  for (const f of [
    "live-update.ps1",
    "web-build.ps1",
    "rollback-tree.ps1",
    "deps-install.ps1",
    "detached-start.mts",
  ])
    copyFileSync(join(repoRoot, "scripts", f), join(root, "scripts", f));
  copyFileSync(
    join(repoRoot, "apps", "coordinator", "src", "detached-process.ts"),
    join(root, "apps", "coordinator", "src", "detached-process.ts"),
  );
  symlinkSync(join(repoRoot, "node_modules"), join(root, "node_modules"), "junction");
  writeFileSync(join(root, ".env"), `LOG_DIR=${join(root, "logs")}\nWEB_PORT=4279\n`);
  const git = (...a: string[]) =>
    execFileSync("git", ["-C", root, ...a], { windowsHide: true, stdio: "ignore" });
  git("init", "-q");
  writeFileSync(join(root, "a.txt"), "a\n");
  git("add", "a.txt");
  git("-c", "user.email=x@x", "-c", "user.name=x", "commit", "-qm", "a");
  writeFileSync(join(root, "a.txt"), "kirli\n");

  const script = (target: string, ek: string[] = []) => {
    const c = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        join(root, "scripts", "live-update.ps1"),
        "-Onceki",
        "aaaaaaa1",
        "-Hedef",
        target,
        ...ek,
      ],
      { cwd: root, windowsHide: true, stdio: "ignore" },
    );
    if (c.pid) pids.add(c.pid);
    return c;
  };

  afterAll(async () => {
    for (const s of lines()) if (pidOf(s)) pids.add(pidOf(s));
    const son = Date.now() + 15_000;
    while ([...pids].some(alive) && Date.now() < son) await new Promise((r) => setTimeout(r, 200));
    for (const pid of pids) if (alive(pid)) killTree(pid);
    // Önce junction: kök silinirken gerçek node_modules'e inilmesin.
    rmSync(join(root, "node_modules"), { force: true, recursive: false });
    await deleteLockOnRelease(root, 60_000);
  }, 120_000);

  it("elle çağrı ayrık kopyayı açıp döner; başlatan ağaç öldürülse de kopya sürer ve kilitte bekler", async () => {
    // Süren bir güncellemeyi taklit eden kilit tutucu: ayrık kopya kilitte bekler; kilit, test bekleyişi
    // gördükten sonra bırakılır. Eskiden 8 sn tutuyordu; yükte kopya kilide geç varınca hiç beklemiyordu
    // (2026-12-06 günlük koşusu). Üst sınır 80 sn: test düşse de tutucu kalmaz.
    const release = join(root, "kilidi-birak");
    const placeholder = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `$ad = 'Local\\WorkspaceCanliGuncelle-' + [BitConverter]::ToString([Security.Cryptography.SHA1]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes('${root}'.ToLowerInvariant()))).Replace('-', '').Substring(0, 16); $m = New-Object System.Threading.Mutex($false, $ad); [void]$m.WaitOne(); 'tutuldu'; $son = (Get-Date).AddSeconds(80); while (-not (Test-Path '${release}') -and (Get-Date) -lt $son) { Start-Sleep -Milliseconds 200 }; $m.ReleaseMutex()`,
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
    );
    if (placeholder.pid) pids.add(placeholder.pid);
    await new Promise<void>((r) => placeholder.stdout!.once("data", () => r()));
    const mainDir = script("bbbbbbb2");
    await wait(() => lines().some((s) => s.includes("bekliyor")), 30_000);
    killTree(mainDir.pid!);
    writeFileSync(release, "");
    await wait(() => lines().some((s) => s.includes("bir şey yapmadan çıktı")), 30_000);
    const l = lines();
    const manual = l.find((s) => s.includes("Elle çağrı"))!;
    const done = l.find((s) => s.includes("bir şey yapmadan çıktı"))!;
    expect(manual).toBeTruthy();
    expect(pidOf(done)).not.toBe(pidOf(manual)); // işi ayrık kopya yaptı
    expect(pidOf(manual)).toBe(mainDir.pid); // başlatan, öldürülen süreçti
  }, 90_000);

  it("kilit boşken ayrık kopya normal akışa geçer (burada kirli kontrolünde durur)", async () => {
    rmSync(log, { force: true });
    script("ccccccc3");
    await wait(() => lines().some((s) => s.includes("Ana checkout temiz değil")), 30_000);
    const l = lines();
    expect(pidOf(l.find((s) => s.includes("temiz değil"))!)).not.toBe(
      pidOf(l.find((s) => s.includes("Elle çağrı"))!),
    );
  }, 60_000);
});
