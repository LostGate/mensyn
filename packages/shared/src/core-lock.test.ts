// Çekirdek kilidi: kullanıcı kurulumunda (system → core\vX) ekip çekirdeğe yazamaz, katmanlara yazabilir.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isLockedPath, lockDecision, lockDenyRules, nativePath } from "./core-lock.mjs";

const win = process.platform === "win32";
const temps: string[] = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

let root = "";
let dev = "";
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "core-lock-"));
  dev = mkdtempSync(join(tmpdir(), "core-lock-dev-"));
  temps.push(root, dev);
  mkdirSync(join(root, "core", "v0.1.0", "scripts"), { recursive: true });
  writeFileSync(join(root, "core", "v0.1.0", "a.txt"), "x");
  symlinkSync(join(root, "core", "v0.1.0"), join(root, "system"), "junction");
  mkdirSync(join(root, "extensions", "overrides"), { recursive: true });
  mkdirSync(join(root, "data", "knowledge", "rules"), { recursive: true });
  mkdirSync(join(dev, "system"), { recursive: true });
});

const sys = (...p: string[]) => join(root, "system", ...p);
const write = (file_path: string, cwd = root) =>
  lockDecision({ tool_name: "Write", tool_input: { file_path }, cwd }, root);
const shell = (command: string, cwd = root, tool = "Bash") =>
  lockDecision({ tool_name: tool, tool_input: { command }, cwd }, root);
const msys = (p: string) =>
  p.replace(/^([A-Za-z]):/, (_, d: string) => `/${d.toLowerCase()}`).replace(/\\/g, "/");

describe.skipIf(!win)("çekirdek kilidi", () => {
  it("dosya araçları: core ve system (bağlantı) altına yazma reddedilir, katmanlar serbest", () => {
    expect(write(sys("a.txt"))?.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(write(join(root, "core", "v0.1.0", "new.mjs"))).not.toBeNull();
    expect(write(join(root, "core", "trusted_signers"))).not.toBeNull();
    expect(write("scripts\\x.mjs", sys())).not.toBeNull();
    expect(write(msys(sys("a.txt")))).not.toBeNull();
    expect(
      lockDecision({ tool_name: "Edit", tool_input: { file_path: sys("a.txt") } }, root),
    ).not.toBeNull();
    expect(write(join(root, "extensions", "overrides", "ekip", "ortak.md"))).toBeNull();
    expect(write(join(root, "data", "knowledge", "rules", "x.md"))).toBeNull();
    expect(write(join(root, "systemx", "a.txt"))).toBeNull();
    expect(
      lockDecision({ tool_name: "Read", tool_input: { file_path: sys("a.txt") } }, root),
    ).toBeNull();
    const reason = write(sys("a.txt"))!.hookSpecificOutput.permissionDecisionReason;
    expect(reason).toMatch(/user install/);
    expect(reason).toContain("bug-report.mjs draft");
  });

  it("kabuk: yazan komut + kilitli yol reddedilir; okuma ve katmana kopyalama serbest", () => {
    const denied = [
      `echo hi > "${sys("a.txt")}"`,
      `echo hi >> ${msys(sys("a.txt"))}`,
      `rm -rf ${msys(join(root, "core", "v0.1.0"))}`,
      `cd ${msys(sys())} && git commit -am fix`,
      `git -C "${sys()}" reset --hard`,
      `cp extensions/overrides/a.txt system/a.txt`,
      `sed -i 's/x/y/' system/a.txt`,
      `attrib -R ${sys("a.txt")}`,
      `node -e "require('fs').writeFileSync('a.txt','y')"`,
    ];
    for (const c of denied.slice(0, 8)) expect(shell(c), c).not.toBeNull();
    expect(shell(denied[8]!, sys()), denied[8]).not.toBeNull();
    expect(shell("npm install left-pad", sys())).not.toBeNull();
    expect(shell(`Set-Content -Path ${sys("a.txt")} -Value 1`, root, "PowerShell")).not.toBeNull();
    expect(
      shell(`Remove-Item -Recurse -Force ${join(root, "core")}`, root, "PowerShell"),
    ).not.toBeNull();
    expect(shell(`"x" | Out-File ${sys("a.txt")}`, root, "PowerShell")).not.toBeNull();

    const allowed = [
      `cat ${msys(sys("a.txt"))}`,
      `grep -rn foo system/`,
      `git -C system status`,
      `git -C system log --oneline -5`,
      `cat system/a.txt > /tmp/copy.txt`,
      `cp system/a.txt extensions/overrides/a.txt`,
      `node system/scripts/bug-report.mjs draft --title x 2>&1`,
      `echo hi > extensions/overrides/note.md`,
      `ls system > /dev/null`,
    ];
    for (const c of allowed) expect(shell(c), c).toBeNull();
    expect(shell(`Get-Content ${sys("a.txt")}`, root, "PowerShell")).toBeNull();
    expect(shell("throttle run -- npm test", sys())).toBeNull();
  });

  it("geliştirici kurulumunda (system gerçek klasör) hiçbir şey reddedilmez", () => {
    expect(
      lockDecision(
        { tool_name: "Write", tool_input: { file_path: join(dev, "system", "a.txt") } },
        dev,
      ),
    ).toBeNull();
    expect(
      lockDecision({ tool_name: "Bash", tool_input: { command: "rm -rf system" }, cwd: dev }, dev),
    ).toBeNull();
  });

  it("izin listesi POSIX biçiminde core, system ve bağlantı hedefini kapsar", () => {
    const rules = lockDenyRules(root);
    const drive = root[0]!.toLowerCase();
    expect(rules).toContain(`Edit(//${drive}${msys(root).slice(2)}/core/**)`);
    expect(rules).toContain(`Edit(//${drive}${msys(root).slice(2)}/system/**)`);
    expect(rules.every((r) => /^Edit\(\/\/[a-z]\//.test(r))).toBe(true);
  });

  it("Git Bash yolu Windows yoluna çevrilir; junction üzerinden yol da kilitli", () => {
    expect(nativePath("/c/Workspace/system")).toBe("C:\\Workspace\\system");
    expect(isLockedPath(root, sys("scripts", "x.mjs"))).toBe(true);
    expect(isLockedPath(root, join(root, "core", "v0.1.0", "scripts", "x.mjs"))).toBe(true);
  });

  it("salt okunur öznitelik yazmayı engeller (kilit katmanı 2)", () => {
    const d = mkdtempSync(join(tmpdir(), "core-ro-"));
    temps.push(d);
    execFileSync("git", ["init", "-q"], { cwd: d, windowsHide: true });
    writeFileSync(join(d, "f.txt"), "x");
    execFileSync("git", ["add", "f.txt"], { cwd: d, windowsHide: true });
    return import("./core-version.mjs").then(({ setTrackedReadOnly }) => {
      expect(setTrackedReadOnly(d, true)).toBe(1);
      expect(() => writeFileSync(join(d, "f.txt"), "y")).toThrow();
      setTrackedReadOnly(d, false);
      writeFileSync(join(d, "f.txt"), "y");
    });
  });
});
