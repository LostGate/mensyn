// Ekip yüzlerinin tepki süresi: bir üyenin durumu değişince terminal sunucusu yeni durumu kontrol
// bağlantısına ne kadar sürede gönderiyor? Eskiden sabit 750 ms aralıkla gönderiyordu; şimdi değişiklik
// 100 ms'de bir kontrol edilip hemen gidiyor. (Zincirin geri kalanı: koordinatör 100 ms'de yazar,
// SSE 100 ms'de okur; toplam hedef < 300 ms.)
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { TeamAction } from "@workspace/db";
import type { Logger } from "../logger";
import {
  CHANGE_INTERVAL_MS,
  TOKEN_TITLE,
  readInfo,
  openTerminalServer,
  type ServerMessage,
} from "./terminal-server";
import type { TeamTerminals } from "./terminals";

const root = mkdtempSync(join(tmpdir(), "gecikme-"));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

async function measure(changeMs?: number): Promise<number[]> {
  const stateDir = join(root, `ekip-${changeMs ?? "v"}`);
  mkdirSync(stateDir, { recursive: true });
  let action: TeamAction | undefined;
  const fake = {
    snapshot: () => [
      {
        id: "calisan1",
        open: true,
        lastOutputAt: 0,
        busy: !!action,
        ...(action ? { action: action } : {}),
      },
    ],
    measurements: () => [],
    messages: () => [],
    addressList: () => [],
    submit: () => true,
    yenileHepsi: () => {},
    stopAll: () => {},
    get: () => undefined,
  } as unknown as TeamTerminals;
  const silent = { info() {}, warn() {}, error() {} } as unknown as Logger;
  const server = await openTerminalServer(fake, {
    stateDir,
    log: silent,
    commit: null,
    cleanup: false,
    ...(changeMs ? { changeMs: changeMs } : {}),
  });
  const info = readInfo(stateDir)!;
  const ws = new WebSocket(`ws://127.0.0.1:${info.port}/kontrol`, {
    headers: { [TOKEN_TITLE]: info.anahtar },
  });
  let last: ServerMessage | null = null;
  ws.on("message", (d) => (last = JSON.parse(String(d)) as ServerMessage));
  await new Promise((r) => ws.once("open", r));
  const durations: number[] = [];
  try {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 37 * i + 60)); // değişim aralığın farklı yerlerine düşsün
      const target = i % 2 === 0 ? "dusunuyor" : undefined;
      const t0 = performance.now();
      action = target ? { kind: "dusunuyor", time: new Date().toISOString() } : undefined;
      for (;;) {
        const u = (last as ServerMessage | null)?.members[0];
        if ((u?.action?.kind ?? undefined) === target) break;
        if (performance.now() - t0 > 3000) throw new Error("durum gelmedi");
        await new Promise((r) => setTimeout(r, 5));
      }
      durations.push(performance.now() - t0);
    }
  } finally {
    ws.close();
    await server.kapat();
  }
  return durations;
}

describe("terminal sunucusu durum gecikmesi", () => {
  it("değişiklik 250 ms içinde gelir (eski sabit aralık 750 ms'ye kadar)", async () => {
    const fresh = await measure();
    const old = await measure(750);
    const worst = (a: number[]) => Math.max(...a);
    console.log(
      `durum gecikmesi ms — yeni: ${fresh.map(Math.round).join(", ")} | eski (750): ${old.map(Math.round).join(", ")}`,
    );
    expect(CHANGE_INTERVAL_MS).toBeLessThanOrEqual(100);
    expect(worst(fresh)).toBeLessThan(250);
    expect(worst(old)).toBeGreaterThan(worst(fresh));
  }, 60_000);
});
