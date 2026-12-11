// Ekip terminallerinin Claude Code'u (#208): SDK paketinin exe'si değil, kullanıcının kurduğu `claude`.
// Bulunamazsa terminal açılmaz, anlaşılır hata durumda ve terminal ekranında görünür, aralıkla yeniden denenir.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Exe from "../claude/exe";
import type { Logger } from "../logger";

const installed = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("../claude/exe", async (original) => ({
  ...(await original<typeof Exe>()),
  installedClaude: installed.fn,
}));

const { ClaudeNotFoundError } = await import("../claude/exe");
const { TeamTerminals, claudeExecutable } = await import("./terminals");

const silent = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger;

describe("ekip terminalinin Claude Code'u", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-terminal-claude-"));
  const saved = process.env.WORKSPACE_CLAUDE_EXE;
  beforeEach(() => {
    delete process.env.WORKSPACE_CLAUDE_EXE;
    installed.fn.mockReset();
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.WORKSPACE_CLAUDE_EXE;
    else process.env.WORKSPACE_CLAUDE_EXE = saved;
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("varsayılan kaynak kurulu claude", () => {
    installed.fn.mockReturnValue({
      path: "C:\\Users\\u\\.local\\bin\\claude.exe",
      version: "2.1.334",
    });
    const team = new TeamTerminals(tmp, join(tmp, "veri"), silent, join(tmp, "projeler"));
    expect(team.claudeSource).toBe("installed");
    expect(team.terminalClaude()).toEqual({
      sdk: "",
      cli: "2.1.334",
      yol: "C:\\Users\\u\\.local\\bin\\claude.exe",
    });
    expect(claudeExecutable()).toBe("C:\\Users\\u\\.local\\bin\\claude.exe");
  });

  it("WORKSPACE_CLAUDE_EXE açık ayarı önce gelir", () => {
    process.env.WORKSPACE_CLAUDE_EXE = "C:\\deneme\\claude.exe";
    expect(claudeExecutable()).toBe("C:\\deneme\\claude.exe");
    expect(installed.fn).not.toHaveBeenCalled();
  });

  it("kurulu claude yoksa terminal açılmaz, hata anlaşılır biçimde görünür ve yeniden denenir", async () => {
    installed.fn.mockImplementation(() => {
      throw new ClaudeNotFoundError(
        "Claude Code is not installed. Install it with the official installer and sign in by running `claude` once.",
      );
    });
    const team = new TeamTerminals(tmp, join(tmp, "veri2"), silent, join(tmp, "projeler"));
    team.startRetryMs = 50;
    vi.spyOn(team, "writeRoleFiles").mockReturnValue({} as ReturnType<typeof team.writeRoleFiles>);
    const t = team.get("calisan1")!;
    let screen = "";
    t.connect((e) => {
      if (e.t === "o") screen += e.d;
    });
    try {
      expect(() => t.start(true)).not.toThrow();
      expect(t.open).toBe(false);
      expect(team.snapshot().find((u) => u.id === "calisan1")!.acilisHatasi?.mesaj).toContain(
        "Claude Code is not installed",
      );
      const until = Date.now() + 5000;
      while (installed.fn.mock.calls.length < 2 && Date.now() < until)
        await new Promise((r) => setTimeout(r, 20));
      expect(installed.fn.mock.calls.length).toBeGreaterThanOrEqual(2);
      // Ekran çıktısı istemciye eşzamansız akar (connect kuyruğu).
      expect(screen).toContain("Claude Code is not installed");
    } finally {
      t.stop();
    }
  });
});
