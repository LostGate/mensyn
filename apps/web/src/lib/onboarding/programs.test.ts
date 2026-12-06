import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { programsForGoals } from "./programs";
import {
  detectProgram,
  detectPrograms,
  installJob,
  resetInstallJobs,
  startInstall,
  wingetArgs,
  wingetMessage,
  wingetPercent,
  type InstallDeps,
  type ProbeDeps,
} from "./programs-server";

const PF = "C:/PF";
const PF86 = "C:/PF86";
const LAD = "C:/LAD";

function probe(o: {
  files?: string[];
  dirs?: Record<string, string[]>;
  out?: Record<string, string>;
}): ProbeDeps {
  const files = new Set((o.files ?? []).map((f) => f.replace(/\\/g, "/")));
  const dirs = Object.fromEntries(
    Object.entries(o.dirs ?? {}).map(([k, v]) => [k.replace(/\\/g, "/"), v]),
  );
  const norm = (p: string) => p.replace(/\\/g, "/");
  return {
    env: { ProgramFiles: PF, "ProgramFiles(x86)": PF86, LOCALAPPDATA: LAD },
    run: async (file, args) => o.out?.[`${norm(file)} ${args.join(" ")}`] ?? null,
    exists: (p) => files.has(norm(p)) || norm(p) in dirs,
    list: (d) => dirs[norm(d)] ?? [],
  };
}

describe("programs for goals", () => {
  it("lists what the chosen goals need, Tailscale always last and optional", () => {
    expect(programsForGoals(["hardware"])).toEqual([
      { id: "python", optional: false },
      { id: "blender", optional: false },
      { id: "kicad", optional: false },
      { id: "tailscale", optional: true },
    ]);
    expect(programsForGoals(["video"]).map((p) => p.id)).toEqual([
      "ffmpeg",
      "blender",
      "tailscale",
    ]);
    expect(programsForGoals([]).map((p) => p.id)).toEqual(["tailscale"]);
  });
});

describe("detecting programs", () => {
  it("reads the Python version and ignores the Store shortcut that prints nothing", async () => {
    expect(
      await detectProgram("python", probe({ out: { "py -3 --version": "Python 3.13.1\n" } })),
    ).toEqual({
      id: "python",
      state: "installed",
      version: "3.13.1",
    });
    expect(
      (await detectProgram("python", probe({ out: { "python --version": "\n" } }))).state,
    ).toBe("missing");
  });

  it("finds ffmpeg through the winget links folder when PATH is stale", async () => {
    const exe = join(LAD, "Microsoft", "WinGet", "Links", "ffmpeg.exe");
    const d = probe({
      files: [exe],
      out: { [`${exe.replace(/\\/g, "/")} -version`]: "ffmpeg version 7.1-full_build-www" },
    });
    expect(await detectProgram("ffmpeg", d)).toEqual({
      id: "ffmpeg",
      state: "installed",
      version: "7.1",
    });
  });

  it("takes Blender and KiCad versions from the newest version folder", async () => {
    const d = probe({
      dirs: {
        [`${PF}/Blender Foundation`]: ["Blender 4.2", "Blender 5.1"],
        [`${PF}/KiCad`]: ["9.0", "10.0"],
      },
      files: [
        `${PF}/Blender Foundation/Blender 4.2/blender.exe`,
        `${PF}/Blender Foundation/Blender 5.1/blender.exe`,
        `${PF}/KiCad/10.0/bin/kicad-cli.exe`,
      ],
    });
    expect(await detectProgram("blender", d)).toMatchObject({ state: "installed", version: "5.1" });
    expect(await detectProgram("kicad", d)).toMatchObject({ state: "installed", version: "10.0" });
    expect((await detectProgram("kicad", probe({}))).state).toBe("missing");
  });

  it("reads the Edge version folder and the Tailscale version line", async () => {
    const edge = `${PF86}/Microsoft/Edge/Application`;
    const ts = `${PF}/Tailscale/tailscale.exe`;
    const d = probe({
      files: [`${edge}/msedge.exe`, ts],
      dirs: { [edge]: ["131.0.2903.70", "142.0.3595.53", "SetupMetrics"] },
      out: { [`${ts} version`]: "1.78.1\n  tailscale commit: abc\n" },
    });
    expect(await detectPrograms(["edge", "tailscale"], d)).toEqual([
      { id: "edge", state: "installed", version: "142.0.3595.53" },
      { id: "tailscale", state: "installed", version: "1.78.1" },
    ]);
    // Kuru çalıştırmada listelenen, kurulu olsa da eksik görünür; kuru çalıştırma kapalıyken yok sayılır.
    const env = { ...d.env, WORKSPACE_INSTALL_DRY_RUN_MISSING: "tailscale" };
    expect(
      await detectPrograms(["tailscale"], {
        ...d,
        env: { ...env, WORKSPACE_INSTALL_DRY_RUN: "1" },
      }),
    ).toEqual([{ id: "tailscale", state: "missing", version: null }]);
    expect(await detectPrograms(["tailscale"], { ...d, env })).toEqual([
      { id: "tailscale", state: "installed", version: "1.78.1" },
    ]);
  });
});

describe("winget output", () => {
  it("parses percent and size progress and strips bar characters", () => {
    expect(wingetPercent("  ██████▒▒▒▒  45%")).toBe(45);
    expect(wingetPercent("  ████  12.0 MB / 48.0 MB")).toBe(25);
    expect(wingetPercent("Successfully installed")).toBeNull();
    expect(wingetMessage("  ██████▒▒▒▒ Downloading https://x/y.exe")).toBe(
      "Downloading https://x/y.exe",
    );
  });

  it("installs silently by exact id from the winget source", () => {
    expect(wingetArgs("KiCad.KiCad")).toEqual(
      expect.arrayContaining([
        "install",
        "--id",
        "KiCad.KiCad",
        "--exact",
        "--silent",
        "--accept-package-agreements",
      ]),
    );
  });
});

describe("installing", () => {
  afterEach(() => resetInstallJobs());

  function fakeWinget(lines: string[], code: number | null, error?: string) {
    const calls: string[][] = [];
    const deps: InstallDeps = {
      env: {},
      tickMs: 1,
      detect: async (id) => ({ id, state: "installed", version: "1.0" }),
      spawnWinget: (args) => {
        calls.push(args);
        let lineFn: (l: string) => void = () => {};
        return {
          onLine: (f) => {
            lineFn = f;
          },
          onExit: (f) => {
            setTimeout(() => {
              for (const l of lines) lineFn(l);
              f(code, error);
            }, 1);
          },
        };
      },
    };
    return { deps, calls };
  }

  // Windows zamanlayıcı çözünürlüğü ~15 ms: kuru çalıştırmanın 6 adımı için bol pay.
  const settle = () => new Promise((r) => setTimeout(r, 250));

  it("runs winget, follows progress and re-detects the version when done", async () => {
    const { deps, calls } = fakeWinget(["Downloading", "  ████ 60%", "Successfully installed"], 0);
    const job = startInstall("kicad", deps);
    expect(job.state).toBe("running");
    expect(startInstall("kicad", deps)).toBe(job);
    await settle();
    expect(calls).toHaveLength(1);
    expect(installJob("kicad")).toMatchObject({
      state: "done",
      percent: 100,
      dryRun: false,
      status: { version: "1.0" },
    });
  });

  it("reports a failed install and a missing winget", async () => {
    startInstall("ffmpeg", fakeWinget(["Installer failed with exit code: 1603"], 1).deps);
    startInstall("python", fakeWinget([], null, "spawn winget ENOENT").deps);
    await settle();
    expect(installJob("ffmpeg")).toMatchObject({
      state: "error",
      message: "Installer failed with exit code: 1603",
    });
    expect(installJob("python")).toMatchObject({ state: "error", message: "winget-missing" });
  });

  it("never calls winget in a dry run and can simulate a failure", async () => {
    const ok = fakeWinget([], 0);
    ok.deps.env = { WORKSPACE_INSTALL_DRY_RUN: "1", WORKSPACE_INSTALL_DRY_RUN_FAIL: "ffmpeg" };
    startInstall("blender", ok.deps);
    startInstall("ffmpeg", ok.deps);
    await settle();
    expect(ok.calls).toHaveLength(0);
    expect(installJob("blender")).toMatchObject({ state: "done", dryRun: true, percent: 100 });
    expect(installJob("ffmpeg")).toMatchObject({ state: "error", dryRun: true });
  });

  it("refuses programs that come with Windows", () => {
    expect(startInstall("edge", fakeWinget([], 0).deps)).toMatchObject({
      state: "error",
      message: "not-installable",
    });
  });
});
