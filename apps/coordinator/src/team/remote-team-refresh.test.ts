// Uçtan uca: Ali arayüzden terminali yenilediğinde (yeni konuşma) koordinatör bunu, yenilemeyi
// bildirmeyen eski kodlu terminal sunucusu açıkken de görür; farkındalık genel koordinatöre bildirir.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { teamRoleList, terminalRoleList } from "@workspace/shared";
import type { Logger } from "../logger";
import { AwarenessLoop, awarenessPath, type SessionLike } from "./awareness-run";
import { infoFile, type ServerMessage } from "./terminal-server";
import { RemoteTeam, mergeRefresh } from "./remote-team";

const tmp = mkdtempSync(join(tmpdir(), "uzak-yenileme-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const silent = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger;
const open = (ws: WebSocket) => new Promise((r) => ws.once("open", r));
const openToServer = (wss: WebSocketServer) =>
  new Promise<number>((r) =>
    wss.once("listening", () => r((wss.address() as { port: number }).port)),
  );

describe("yenilemeBirlestir", () => {
  it("aynı elle yenileme tek olay; farklıysa en yenisi", () => {
    const local = { time: 1000, kaynak: "kullanici" as const };
    expect(mergeRefresh(undefined, local)).toBe(local);
    expect(mergeRefresh({ time: 1200, kaynak: "kullanici" }, local)).toBe(local);
    const log = { time: 90_000, kaynak: "acilis" as const };
    expect(mergeRefresh(log, local)).toBe(log);
    expect(mergeRefresh({ time: 500, kaynak: "sifirlama" }, local)).toBe(local);
  });
});

describe("elle yenileme koordinatörde (eski terminal sunucusu)", () => {
  it("arayüzün yeni konuşma iletisi sunucuya gider ve genel koordinatöre hemen bildirilir", async () => {
    const stateDir = join(tmp, "ekip");
    mkdirSync(stateDir, { recursive: true });
    // Eski kodlu sunucu: durumda `yenileme` yok, `yeni` iletisini yalnız alır.
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    const port = await openToServer(server);
    const incoming: [string, string][] = [];
    const status: ServerMessage = {
      t: "durum",
      commit: "eski",
      pid: process.pid,
      members: terminalRoleList().map((r) => ({
        id: r.id,
        open: true,
        lastOutputAt: 0,
        busy: false,
      })),
      messages: [],
      adresler: [],
    };
    server.on("connection", (ws, req) => {
      if (req.url === "/kontrol") ws.send(JSON.stringify(status));
      else ws.on("message", (d) => incoming.push([req.url ?? "", String(d)]));
    });
    writeFileSync(
      infoFile(stateDir),
      JSON.stringify({ pid: process.pid, port, anahtar: "k", commit: "eski", baslangic: "" }),
    );
    const team = new RemoteTeam({
      stateDir,
      workspaceRoot: tmp,
      log: silent,
      startServer: () => {},
    });
    // Arayüz → koordinatör köprüsü (server.ts'deki gibi terminalBagla).
    const bridge = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    const bridgePort = await openToServer(bridge);
    bridge.on("connection", (ws, req) => team.bindTerminal(req.url!.split("/").at(-1)!, ws));
    const notifications: string[] = [];
    const general: SessionLike = {
      project: null,
      open: true,
      messages: () => [],
      notify: (m) => (notifications.push(m), true),
    };
    const project: SessionLike = { ...general, project: "oyun-projesi", notify: () => true };
    const roles = teamRoleList()
      .filter((r) => r.id !== "koordinator")
      .map((r) => ({
        id: r.id,
        label: r.label,
      }));
    const loop = new AwarenessLoop({
      dosya: awarenessPath(stateDir),
      roles: roles,
      bagli: () => team.bagli,
      members: () => team.snapshot(),
      memberMessages: () => [],
      oturumlar: () => [general, project],
      guncelleme: () => null,
      depolar: () => [],
      log: { warn: () => {}, error: () => {} },
    });
    try {
      team.start();
      await expect.poll(() => team.bagli, { timeout: 40_000 }).toBe(true);
      loop.tick();
      expect(notifications).toEqual([]);

      const window = new WebSocket(`ws://127.0.0.1:${bridgePort}/terminal/calisan3`);
      await open(window);
      window.send(JSON.stringify({ t: "i", d: "a" }));
      window.send(JSON.stringify({ t: "yeni" }));
      await expect.poll(() => incoming.length, { timeout: 20_000 }).toBe(2);
      expect(incoming[1]).toEqual(["/terminal/calisan3", '{"t":"yeni"}']);
      window.close();

      expect(team.snapshot().find((u) => u.id === "calisan3")!.yenileme?.kaynak).toBe("kullanici");
      loop.tick();
      expect(notifications).toHaveLength(1);
      expect(notifications[0]).toContain("Nova terminal was refreshed (Ali).");
      loop.tick();
      expect(notifications).toHaveLength(1);
    } finally {
      team.stop();
      bridge.close();
      server.close();
    }
  }, 90_000);
});
