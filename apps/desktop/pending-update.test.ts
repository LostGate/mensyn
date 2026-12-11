// Ertelenmiş masaüstü güncellemesi: uygulama kapanırken kayıt varsa tamamlayıcı betik başlatılır.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import { PENDING_FILE, pendingUpdateCommand, runPendingUpdate } from "./pending-update.cjs";

const root = "C:/kok/system";
const all = () => true;

describe("ertelenmiş masaüstü güncellemesi (kapanış)", () => {
  it("kayıt yoksa, uzak kipte ya da Windows dışında hiçbir şey başlatmaz", () => {
    const noMarker = (p: string) => !p.endsWith(".desktop-pending.json");
    expect(pendingUpdateCommand({ root, exists: noMarker, pid: 7, platform: "win32" })).toBeNull();
    expect(
      pendingUpdateCommand({ root, exists: all, pid: 7, remote: true, platform: "win32" }),
    ).toBeNull();
    expect(pendingUpdateCommand({ root, exists: all, pid: 7, platform: "linux" })).toBeNull();
  });

  it("kayıt varsa betiği gizli konsolda, kapanan sürecin PID'siyle başlatır", () => {
    const c = pendingUpdateCommand({ root, exists: all, pid: 4242, platform: "win32" });
    expect(c.file).toBe("powershell.exe");
    expect(c.args.slice(-3)).toEqual([
      join(root, "scripts", "desktop-deps.ps1"),
      "-WaitPid",
      "4242",
    ]);
    // detached değil: konsolsuz powershell 5.1 hiçbir şey yapmadan çıkıyor.
    expect(c.options).toEqual({ cwd: root, stdio: "ignore", windowsHide: true });
  });

  it.skipIf(process.platform !== "win32")("başlatma hatası kapanışı bozmaz", () => {
    const unref = vi.fn();
    const spawn = vi.fn(() => ({ unref }));
    expect(runPendingUpdate({ root, exists: all, spawn, pid: 1 })).toBe(true);
    expect(unref).toHaveBeenCalledOnce();
    const failing = () => {
      throw new Error("ENOENT");
    };
    expect(runPendingUpdate({ root, exists: all, spawn: failing, pid: 1 })).toBe(false);
  });

  it("kayıt dosyası ve betik parametresi PowerShell tarafıyla aynı; main.cjs kapanışta çağırır", () => {
    const repo = join(__dirname, "..", "..");
    const lib = readFileSync(join(repo, "scripts", "deps-install.ps1"), "utf8");
    expect(lib).toContain(PENDING_FILE);
    expect(readFileSync(join(repo, "scripts", "desktop-deps.ps1"), "utf8")).toContain(
      "[int]$WaitPid",
    );
    const main = readFileSync(join(__dirname, "main.cjs"), "utf8");
    expect(main).toMatch(/app\.on\("will-quit", \(\) =>\s+runPendingUpdate\(/);
    expect(readFileSync(join(repo, ".gitignore"), "utf8")).toContain(
      "scripts/.desktop-pending.json",
    );
  });
});
