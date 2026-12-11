import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ClaudeNotFoundError,
  MIN_CLAUDE_VERSION,
  compareVersions,
  findInstalledClaude,
  installedClaude,
  parseClaudeVersion,
} from "./exe";

const only =
  (...paths: string[]) =>
  (p: string) =>
    paths.includes(p);

describe("kurulu Claude Code'u bulma", () => {
  const home = join("C:", "Users", "u");
  const native = join(home, ".local", "bin", "claude.exe");
  const npmDir = join("C:", "npm");
  const npmExe = join(npmDir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");

  it("açık ayar her şeyden önce gelir", () => {
    const explicit = join("D:", "c", "claude.exe");
    expect(
      findInstalledClaude({
        env: { WORKSPACE_CLAUDE_EXE: explicit, PATH: npmDir },
        platform: "win32",
        home,
        exists: only(explicit, native),
      }),
    ).toBe(explicit);
  });

  it("yerel kurulum PATH'ten önce gelir", () => {
    expect(
      findInstalledClaude({
        env: { PATH: npmDir },
        platform: "win32",
        home,
        exists: only(native, join(npmDir, "claude.cmd"), npmExe),
      }),
    ).toBe(native);
  });

  it("npm kurulumunda claude.cmd yerine yanındaki gerçek exe kullanılır", () => {
    expect(
      findInstalledClaude({
        env: { Path: `C:\\baska;${npmDir}` },
        platform: "win32",
        home,
        exists: only(join(npmDir, "claude.cmd"), npmExe),
      }),
    ).toBe(npmExe);
  });

  it("Windows dışında PATH'teki claude", () => {
    expect(
      findInstalledClaude({
        env: { PATH: "/usr/bin:/opt/bin" },
        platform: "linux",
        home: "/home/u",
        exists: only(join("/opt/bin", "claude")),
      }),
    ).toBe(join("/opt/bin", "claude"));
  });

  it("hiçbir yerde yoksa null", () => {
    expect(
      findInstalledClaude({ env: { PATH: npmDir }, platform: "win32", home, exists: () => false }),
    ).toBeNull();
  });
});

describe("sürüm", () => {
  it("sürüm metnini ayrıştırır ve karşılaştırır", () => {
    expect(parseClaudeVersion("2.1.334 (Claude Code)\n")).toBe("2.1.334");
    expect(parseClaudeVersion("bilinmiyor")).toBeNull();
    expect(compareVersions("2.1.334", "2.1.325")).toBeGreaterThan(0);
    expect(compareVersions("2.1.99", "2.1.325")).toBeLessThan(0);
    expect(compareVersions("2.2.0", "2.1.999")).toBeGreaterThan(0);
    expect(compareVersions("2.1.325", "2.1.325")).toBe(0);
  });

  it("kurulu değilse, sürüm okunamıyorsa ya da eskiyse anlaşılır hata", () => {
    const exe = join("C:", "c", "claude.exe");
    const found = { env: { WORKSPACE_CLAUDE_EXE: exe }, exists: only(exe) };
    expect(() => installedClaude({ env: {}, home: "C:\\yok", exists: () => false })).toThrow(
      ClaudeNotFoundError,
    );
    expect(() => installedClaude({ ...found, version: () => null })).toThrow(/version/);
    expect(() => installedClaude({ ...found, version: () => "2.1.200" })).toThrow(/older/);
    expect(installedClaude({ ...found, version: () => MIN_CLAUDE_VERSION })).toEqual({
      path: exe,
      version: MIN_CLAUDE_VERSION,
    });
  });
});
