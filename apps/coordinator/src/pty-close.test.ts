import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pty from "node-pty";
import { afterAll, describe, expect, it, vi } from "vitest";
import { consoleProcessList, fixPtyClosing } from "./pty-close";

const windows = process.platform === "win32";

describe.skipIf(!windows)("pty kapatma (conpty konsol listesi ajanı)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-pty-kapatma-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("ajan çökerse beklemeden boş liste döner, yığın dökmez", async () => {
    const agent = join(tmp, "coken.cjs");
    writeFileSync(agent, 'throw new Error("AttachConsole failed");');
    const t0 = Date.now();
    expect(await consoleProcessList(agent, 123456)).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(4_000);
  });

  it("ajanın listesini olduğu gibi döner", async () => {
    const agent = join(tmp, "liste.cjs");
    writeFileSync(agent, "process.send({ consoleProcessList: [7, 8] }); process.exit(0);");
    expect(await consoleProcessList(agent, 1)).toEqual([7, 8]);
  });

  // 2026-10-20: kabuğu zaten kapanmış pty kapatılınca node-pty 5 sn sonra eski PID'i öldürüyordu;
  // PID yeniden kullanılınca teslim testinde ilgisiz bir vitest işçisi öldü.
  it("kabuğu kapanmış pty kapatılınca eski kabuk PID'ine sinyal gönderilmez", async () => {
    fixPtyClosing();
    const p = pty.spawn(process.execPath, ["-e", "process.exit(0)"], { cols: 80, rows: 24 });
    const shell = p.pid;
    await new Promise<void>((r) => p.onExit(() => r()));
    const kill = vi.spyOn(process, "kill");
    try {
      p.kill();
      await new Promise((r) => setTimeout(r, 6_000));
      expect(kill.mock.calls.filter(([pid]) => pid === shell)).toEqual([]);
    } finally {
      kill.mockRestore();
    }
  }, 15_000);
});
