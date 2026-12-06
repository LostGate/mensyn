// Karşılamadaki programlar adımının sunucu tarafı: kurulu mu (sürümüyle) algılama ve kullanıcının
// tıklamasıyla winget kurulumu. Kuru çalıştırma (WORKSPACE_INSTALL_DRY_RUN=1) gerçek kurulum yapmaz,
// ilerlemeyi taklit eder (deneme ve önizleme için). Yalnız node.
import { execFile, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { blenderPath, kicadBinPath } from "@workspace/shared/makine";
import {
  PROGRAMS,
  programInfo,
  type InstallJob,
  type ProgramId,
  type ProgramStatus,
} from "./programs";

const DETECT_TIMEOUT_MS = 5000;

type Env = Record<string, string | undefined>;

export interface ProbeDeps {
  env: Env;
  /** Komutu çalıştırır, çıktıyı (stdout+stderr) döner; bulunamaz ya da hata verirse null. */
  run: (file: string, args: string[]) => Promise<string | null>;
  exists: (path: string) => boolean;
  list: (dir: string) => string[];
}

export function runCommand(file: string, args: string[]): Promise<string | null> {
  return new Promise((done) => {
    execFile(
      file,
      args,
      { timeout: DETECT_TIMEOUT_MS, windowsHide: true, encoding: "utf8" },
      (err, stdout, stderr) => done(err ? null : `${stdout}\n${stderr}`),
    );
  });
}

export const defaultProbeDeps = (): ProbeDeps => ({
  env: process.env,
  run: runCommand,
  exists: existsSync,
  list: (dir) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  },
});

const found = (id: ProgramId, version: string | null): ProgramStatus => ({
  id,
  state: "installed",
  version,
});
const missing = (id: ProgramId): ProgramStatus => ({ id, state: "missing", version: null });

/** Çıktıdaki ilk sürüm numarası ("Python 3.13.1" → "3.13.1"). */
export function versionIn(text: string | null, pattern: RegExp): string | null {
  return text?.match(pattern)?.[1] ?? null;
}

/** winget'in PATH'e eklediği kısayol klasörü: kurulumdan hemen sonra sunucunun eski PATH'i görmez. */
function wingetLinks(env: Env): string | null {
  return env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links") : null;
}

async function firstOutput(d: ProbeDeps, tries: [string, string[]][]): Promise<string | null> {
  for (const [file, args] of tries) {
    const out = await d.run(file, args);
    if (out?.trim()) return out;
  }
  return null;
}

export async function detectProgram(
  id: ProgramId,
  d: ProbeDeps = defaultProbeDeps(),
): Promise<ProgramStatus> {
  const links = wingetLinks(d.env);
  switch (id) {
    case "python": {
      // Microsoft Store kısayolu (WindowsApps\python.exe) sürüm yazmaz: sürüm yoksa kurulu sayılmaz.
      const out = await firstOutput(d, [
        ["py", ["-3", "--version"]],
        ["python", ["--version"]],
      ]);
      const v = versionIn(out, /Python (\d+\.\d+(?:\.\d+)?)/);
      return v ? found(id, v) : missing(id);
    }
    case "ffmpeg": {
      const tries: [string, string[]][] = [["ffmpeg", ["-version"]]];
      if (links && d.exists(join(links, "ffmpeg.exe")))
        tries.push([join(links, "ffmpeg.exe"), ["-version"]]);
      const out = await firstOutput(d, tries);
      const v = versionIn(out, /ffmpeg version (\S+)/);
      return out ? found(id, v?.replace(/-.*$/, "") ?? null) : missing(id);
    }
    case "blender": {
      const exe = blenderPath(d.env as NodeJS.ProcessEnv, { var: d.exists, listele: d.list });
      if (!exe) return missing(id);
      return found(id, versionIn(basename(dirname(exe)), /(\d+\.\d+(?:\.\d+)?)/));
    }
    case "kicad": {
      const bin = kicadBinPath(d.env as NodeJS.ProcessEnv, { var: d.exists, listele: d.list });
      if (!bin) return missing(id);
      return found(id, versionIn(basename(dirname(bin)), /(\d+\.\d+(?:\.\d+)?)/));
    }
    case "edge": {
      const base = join(
        d.env["ProgramFiles(x86)"] || "C:/Program Files (x86)",
        "Microsoft",
        "Edge",
        "Application",
      );
      if (!d.exists(join(base, "msedge.exe"))) return missing(id);
      const versions = d.list(base).filter((n) => /^\d+\.\d+\.\d+\.\d+$/.test(n));
      versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      return found(id, versions[0] ?? null);
    }
    case "tailscale": {
      const exe = join(d.env.ProgramFiles || "C:/Program Files", "Tailscale", "tailscale.exe");
      const out = await firstOutput(
        d,
        d.exists(exe) ? [[exe, ["version"]]] : [["tailscale", ["version"]]],
      );
      return out ? found(id, versionIn(out, /^\s*(\d+\.\d+(?:\.\d+)?)/m)) : missing(id);
    }
  }
}

export async function detectPrograms(
  ids: readonly ProgramId[],
  d: ProbeDeps = defaultProbeDeps(),
): Promise<ProgramStatus[]> {
  // Kuru çalıştırmada (önizleme/deneme) listelenenler kurulu olsa da eksik gösterilir; kurulum yolu
  // gerçek kurulum yapmadan gösterilebilsin diye.
  const fakeMissing = isDryRun(d.env) ? idList(d.env.WORKSPACE_INSTALL_DRY_RUN_MISSING) : [];
  return Promise.all(
    ids.map((id) =>
      fakeMissing.includes(id)
        ? Promise.resolve<ProgramStatus>({ id, state: "missing", version: null })
        : detectProgram(id, d).catch((): ProgramStatus => ({
            id,
            state: "unknown",
            version: null,
          })),
    ),
  );
}

const idList = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

// --- Kurulum ---------------------------------------------------------------------------------

export function isDryRun(env: Env = process.env): boolean {
  return env.WORKSPACE_INSTALL_DRY_RUN === "1";
}

export function wingetArgs(packageId: string): string[] {
  return [
    "install",
    "--id",
    packageId,
    "--exact",
    "--source",
    "winget",
    "--accept-source-agreements",
    "--accept-package-agreements",
    "--disable-interactivity",
    "--silent",
  ];
}

/** winget çıktısından ilerleme yüzdesi ("██▒▒ 45%" ya da "12.0 MB / 30.0 MB"). */
export function wingetPercent(line: string): number | null {
  const pct = line.match(/(\d{1,3})\s*%/);
  if (pct) return Math.min(100, Number(pct[1]));
  const mb = line.match(/([\d.]+)\s*([KMG]B)\s*\/\s*([\d.]+)\s*([KMG]B)/);
  if (mb) {
    const unit = (u: string) => ({ KB: 1, MB: 1024, GB: 1024 * 1024 })[u] ?? 1;
    const done = Number(mb[1]) * unit(mb[2]!);
    const all = Number(mb[3]) * unit(mb[4]!);
    return all > 0 ? Math.min(100, Math.round((done / all) * 100)) : null;
  }
  return null;
}

/** Çıktı satırından gösterilecek kısa durum (ilerleme çubuğu karakterleri ayıklanır). */
export function wingetMessage(line: string): string {
  return line
    .replace(/[█▒■□\u2580-\u259f]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface InstallDeps {
  env: Env;
  spawnWinget: (args: string[]) => {
    onLine: (fn: (line: string) => void) => void;
    onExit: (fn: (code: number | null, error?: string) => void) => void;
  };
  detect: (id: ProgramId) => Promise<ProgramStatus>;
  /** Kuru çalıştırmanın adım aralığı (test hızlandırır). */
  tickMs: number;
}

function realSpawn(args: string[]): ReturnType<InstallDeps["spawnWinget"]> {
  const child = spawn("winget", args, { windowsHide: true });
  const lineFns: ((l: string) => void)[] = [];
  const exitFns: ((c: number | null, e?: string) => void)[] = [];
  let buf = "";
  const feed = (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    const parts = buf.split(/\r\n|\r|\n/);
    buf = parts.pop() ?? "";
    for (const p of parts) if (p.trim()) for (const f of lineFns) f(p);
  };
  child.stdout.on("data", feed);
  child.stderr.on("data", feed);
  child.on("error", (e) => {
    for (const f of exitFns) f(null, e.message);
  });
  child.on("close", (code) => {
    if (buf.trim()) for (const f of lineFns) f(buf);
    for (const f of exitFns) f(code);
  });
  return { onLine: (f) => lineFns.push(f), onExit: (f) => exitFns.push(f) };
}

export const defaultInstallDeps = (): InstallDeps => ({
  env: process.env,
  spawnWinget: realSpawn,
  detect: (id) => detectProgram(id),
  tickMs: 450,
});

/** Kurulum işleri süreç boyunca tek yerde (Next rota modülleri ayrı paketlenebilir). */
const jobs: Map<ProgramId, InstallJob> = ((
  globalThis as { __wsInstallJobs?: Map<ProgramId, InstallJob> }
).__wsInstallJobs ??= new Map());

export function installJob(id: ProgramId): InstallJob | null {
  return jobs.get(id) ?? null;
}

export function resetInstallJobs(): void {
  jobs.clear();
}

/** Kurulumu başlatır; aynı program için süren iş varsa onu döner. */
export function startInstall(id: ProgramId, d: InstallDeps = defaultInstallDeps()): InstallJob {
  const running = jobs.get(id);
  if (running?.state === "running") return running;
  const info = programInfo(id);
  const dryRun = isDryRun(d.env);
  const job: InstallJob = { id, state: "running", percent: 0, message: "", dryRun };
  jobs.set(id, job);
  if (!info.winget) {
    Object.assign(job, { state: "error", percent: null, message: "not-installable" });
    return job;
  }
  const finish = async (ok: boolean, message: string) => {
    job.state = ok ? "done" : "error";
    job.message = message;
    if (ok) {
      job.percent = 100;
      job.status = dryRun
        ? { id, state: "installed", version: null }
        : await d.detect(id).catch(() => undefined);
    }
  };
  if (dryRun) {
    // Gerçek winget çağrılmaz: indirme ve kurulum aşamaları taklit edilir.
    const failIds = idList(d.env.WORKSPACE_INSTALL_DRY_RUN_FAIL);
    const steps = [10, 28, 46, 64, 82, 100];
    let i = 0;
    const tick = () => {
      const p = steps[i++]!;
      if (failIds.includes(id) && p >= 64) {
        void finish(false, "dry-run: simulated failure (0x80070005)");
        return;
      }
      job.percent = p;
      job.message = p < 64 ? "downloading" : "installing";
      if (p >= 100) void finish(true, `dry-run: winget ${wingetArgs(info.winget!).join(" ")}`);
      else setTimeout(tick, d.tickMs);
    };
    setTimeout(tick, d.tickMs);
    return job;
  }
  const proc = d.spawnWinget(wingetArgs(info.winget));
  proc.onLine((line) => {
    const p = wingetPercent(line);
    if (p !== null) job.percent = p;
    const m = wingetMessage(line);
    if (m && !/^[\d.\s%KMGB/]+$/.test(m)) job.message = m;
  });
  proc.onExit((code, error) => {
    if (error) void finish(false, /ENOENT/.test(error) ? "winget-missing" : error);
    else void finish(code === 0, code === 0 ? job.message : job.message || `winget exit ${code}`);
  });
  return job;
}

export const PROGRAM_COUNT = PROGRAMS.length;
