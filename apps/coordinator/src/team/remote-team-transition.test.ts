// Rol geçişi: canlı güncelleme yalnız koordinatörü yeniler; terminal sunucusu günlük yenilemeye dek eski
// kodla (eski uzman adlarıyla) çalışır. Yeni koordinatör ona yeni çalışan kimlikleriyle erişebilmeli;
// yoksa ekip kontrolü /terminal/calisanN'de düşer ve güncelleme geri alınır (2026-10-17 02:05).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { createLogger } from "../logger";
import { TOKEN_TITLE, infoFile, type ServerMessage } from "./terminal-server";
import { RemoteTeam } from "./remote-team";

async function wait<T>(fn: () => T | undefined | null | false, ms = 10_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("eski terminal sunucusuyla yeni roller", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-gecis-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("eski uzman adları yeni çalışan kimlikleriyle görünür, mesaj ve terminal eski ada gider", async () => {
    const key = "anahtar";
    const sent: unknown[] = [];
    const terminalPaths: string[] = [];
    const wss = new WebSocketServer({
      host: "127.0.0.1",
      port: 0,
      verifyClient: ({ req }: { req: IncomingMessage }) => req.headers[TOKEN_TITLE] === key,
    });
    await new Promise((r) => wss.once("listening", r));
    const port = (wss.address() as { port: number }).port;
    const member = (id: string) => ({ id, open: true, lastOutputAt: 0, busy: false });
    const status: ServerMessage = {
      t: "durum",
      commit: "eski",
      pid: process.pid,
      members: [member("yazilim"), member("mekanik"), member("arge")],
      messages: [],
      adresler: [],
    };
    wss.on("connection", (ws, req) => {
      if (req.url === "/kontrol") {
        ws.send(JSON.stringify(status));
        ws.on("message", (d) => sent.push(JSON.parse(String(d))));
        return;
      }
      terminalPaths.push(req.url ?? "");
      ws.send(JSON.stringify({ t: "durum", acik: true }));
    });
    writeFileSync(
      infoFile(tmp),
      JSON.stringify({ pid: process.pid, port, anahtar: key, commit: "eski", baslangic: "" }),
    );

    const team = new RemoteTeam({
      stateDir: tmp,
      workspaceRoot: tmp,
      log: createLogger(join(tmp, "logs"), "test.log"),
      startServer: () => {
        throw new Error("sunucu zaten açık");
      },
    });
    team.start();
    try {
      await wait(() => team.bagli);
      expect(team.snapshot().map((u) => u.id)).toEqual(["calisan1", "calisan4", "calisan6"]);

      expect(team.submit("calisan4", "selam")).toBe(true);
      expect(team.submit("yazilim", "eski adla")).toBe(true);
      expect(team.submit("calisan2", "yok")).toBe(false);
      await wait(() => sent.length === 2);
      expect(sent).toEqual([
        { t: "gonder", id: "mekanik", text: "selam", metin: "selam" },
        { t: "gonder", id: "yazilim", text: "eski adla", metin: "eski adla" },
      ]);

      // Arayüz /terminal/calisan1 ister; eski sunucuda yazilim terminaline aktarılır.
      const clientServer = new WebSocketServer({ host: "127.0.0.1", port: 0 });
      await new Promise((r) => clientServer.once("listening", r));
      clientServer.on("connection", (ws) => team.bindTerminal("calisan1", ws));
      const ip = (clientServer.address() as { port: number }).port;
      const window = new WebSocket(`ws://127.0.0.1:${ip}`);
      const first = await new Promise<string>((r) => window.once("message", (d) => r(String(d))));
      expect(JSON.parse(first)).toEqual({ t: "durum", acik: true });
      expect(terminalPaths).toEqual(["/terminal/yazilim"]);
      window.close();
      clientServer.close();
    } finally {
      team.stop();
      wss.close();
    }
  });
});
