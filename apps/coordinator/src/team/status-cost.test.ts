// Uzak bağlantı gecikmesi (2026-12-06): durum yayını her 100 ms'de üye başına tüm ekibin ölçümünü
// yeniden hesaplıyordu (10 üyede tur başına ~200 etkinlik). Ölçüm tur başına bir kez yapılmalı ve
// üye sayısıyla büyümemeli.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { Logger } from "../logger";
import { TOKEN_TITLE, readInfo, openTerminalServer, type ServerMessage } from "./terminal-server";
import type { TeamTerminals } from "./terminals";

const root = mkdtempSync(join(tmpdir(), "durum-maliyeti-"));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

describe("terminal sunucusu durum yayını", () => {
  it("ölçümleri her durumda bir kez hesaplar ve üyelere doğru dağıtır", async () => {
    const stateDir = join(root, "ekip");
    mkdirSync(stateDir, { recursive: true });
    const ids = Array.from({ length: 10 }, (_, i) => `calisan${i + 1}`);
    let measureCalls = 0;
    let snapshotCalls = 0;
    const fake = {
      snapshot: () => {
        snapshotCalls++;
        return ids.map((id) => ({ id, open: true, lastOutputAt: 0, busy: false }));
      },
      measurements: () => {
        measureCalls++;
        return ids.map((id, i) => ({
          id,
          open: true,
          busy: false,
          context: 1000 * (i + 1),
          bostaMs: 0,
          pendingHelper: 0,
        }));
      },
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
      cleanup: { intervalMs: 3_600_000 },
    });
    const info = readInfo(stateDir)!;
    const ws = new WebSocket(`ws://127.0.0.1:${info.port}/kontrol`, {
      headers: { [TOKEN_TITLE]: info.anahtar },
    });
    let last: ServerMessage | null = null;
    ws.on("message", (d) => {
      const m = JSON.parse(String(d)) as ServerMessage;
      if (m.t === "durum") last = m;
    });
    try {
      await new Promise((r) => ws.once("open", r));
      measureCalls = 0;
      snapshotCalls = 0;
      await new Promise((r) => setTimeout(r, 600));
      expect(snapshotCalls).toBeGreaterThan(0);
      // Eskiden üye başına bir çağrı: 10 üyede snapshot sayısının 10 katı.
      expect(measureCalls).toBe(snapshotCalls);
      const members = (last as ServerMessage | null)?.members ?? [];
      expect(members.map((u) => u.id)).toEqual(ids);
      expect(members.map((u) => u.context)).toEqual(ids.map((_, i) => 1000 * (i + 1)));
    } finally {
      ws.close();
      await server.kapat();
    }
  });
});
