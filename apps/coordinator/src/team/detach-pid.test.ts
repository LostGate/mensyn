// Uçtan uca (gerçek conpty): kendisi sıfır olmayan kodla çıkan terminal yeniden açılırken eski PID'ine
// sinyal gönderilmez. Süreç zaten bitmiştir; PID başka bir sürece verilmiş olabilir. 2026-10-20: teslim
// testinde ilgisiz bir vitest işçisi bu yüzden öldü ("Worker exited unexpectedly").
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Logger } from "../logger";
import { TeamTerminals } from "./terminals";

const windows = process.platform === "win32";

async function wait<T>(fn: () => T | undefined | null | false, ms = 20_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe.skipIf(!windows)("kopma sonrası PID", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-kopma-pid-"));
  const oldEnv = { ...process.env };
  process.env.WORKSPACE_CLAUDE_EXE = process.execPath;
  process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([
    "-e",
    "setTimeout(() => process.exit(3), 300)",
  ]);
  const warnings: { pid?: number; msg: string }[] = [];
  const log = {
    info: () => {},
    warn: (o: { pid?: number }, msg: string) => warnings.push({ ...o, msg }),
    error: () => {},
    debug: () => {},
  } as unknown as Logger;
  const team = new TeamTerminals(tmp, join(tmp, "veri"), log, join(tmp, "projeler"));
  team.disconnectAgainMs = 60_000; // yeniden açma bu testte gerekmez

  afterAll(() => {
    team.stopAll();
    process.env = oldEnv;
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // Windows klasörü bir süre tutabilir; geçici klasör
    }
  });

  it("kendisi çıkan sürecin (çıkış kodu var) eski PID'i öldürülmez", async () => {
    const kill = vi.spyOn(process, "kill");
    try {
      const t = team.get("calisan1")!;
      t.start();
      const k = await wait(() =>
        warnings.find(
          (u) => u.msg.startsWith("unexpected exit") || u.msg.startsWith("beklenmedik kapanma"),
        ),
      );
      expect(k.pid).toBeGreaterThan(0);
      expect(kill.mock.calls.filter(([pid]) => pid === k.pid)).toEqual([]);
    } finally {
      kill.mockRestore();
    }
  }, 30_000);
});
