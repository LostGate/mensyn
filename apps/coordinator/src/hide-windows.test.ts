import cp, { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { hiddenArguments, hideWindows } from "./hide-windows";

const fn = () => {};

describe("pencere-gizle", () => {
  it("seçenek nesnesine windowsHide: true ekler, açık false'a dokunmaz", () => {
    expect(hiddenArguments(["git", ["log"], { cwd: "x" }], true)).toEqual([
      "git",
      ["log"],
      { cwd: "x", windowsHide: true },
    ]);
    expect(hiddenArguments(["git", ["log"], { windowsHide: false }], true)[2]).toEqual({
      windowsHide: false,
    });
    expect(hiddenArguments(["git"], true)).toEqual(["git", { windowsHide: true }]);
    expect(hiddenArguments(["git", ["log"]], true)).toEqual([
      "git",
      ["log"],
      { windowsHide: true },
    ]);
    expect(hiddenArguments(["git", { cwd: "x" }], true)[1]).toEqual({
      cwd: "x",
      windowsHide: true,
    });
    expect(hiddenArguments(["git", ["log"], fn], true)).toEqual([
      "git",
      ["log"],
      { windowsHide: true },
      fn,
    ]);
    expect(hiddenArguments(["dir", fn], false)).toEqual(["dir", { windowsHide: true }, fn]);
    expect(hiddenArguments(["a.js", ["1"]], true)).toEqual(["a.js", ["1"], { windowsHide: true }]);
  });

  it.runIf(process.platform === "win32")(
    "yama CJS nesnesini ve ESM adlı içe aktarmayı değiştirir, süreçler çalışmaya devam eder",
    async () => {
      const before = cp.fork;
      hideWindows();
      hideWindows(); // ikinci çağrı tekrar sarmaz
      expect(cp.fork).not.toBe(before);
      const { spawnSync: esm } = await import("node:child_process");
      expect(esm).toBe(cp.spawnSync);
      const r = spawnSync(process.execPath, ["-e", "process.stdout.write('ok')"], {
        encoding: "utf8",
        windowsHide: true,
      });
      expect(r.stdout).toBe("ok");
      const { promisify } = await import("node:util");
      const { stdout } = await promisify(cp.execFile)(process.execPath, ["-e", "console.log(1)"], {
        windowsHide: true,
      });
      expect(stdout.trim()).toBe("1");
    },
  );
});
