// "Uygulayalım mı?" uçtan uca: istek sahte koordinatör sohbet ws'sine ulaşır, kayıt kalıcı "İstendi"
// olur, ikinci istek ikinci mesaj göndermez.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { UPDATE_FILE, UPDATE_REQUEST_FILE, type UpdateRecord } from "@workspace/shared";
import { readRequests } from "@/lib/updates";
import { POST } from "./route";

const record = (id: string, suggestion = true): UpdateRecord => ({
  id,
  tarih: "2026-11-18",
  kaynak: "claude-code",
  baslik: "Yeni `/loop` komutu",
  ozet: "Özet.",
  oneri: suggestion
    ? {
        ozellik: "`/loop` ile tekrar",
        nerede: "Toplantı > Günlük özet",
        kazanc: "Daha az elle tetikleme",
      }
    : null,
  baglanti: "https://example.com/changelog",
  ogeler: ["claude-code:2.1.400"],
  eklendi: "2026-11-18T10:00:00.000Z",
});

describe("/api/meeting/request-update", () => {
  let dir: string;
  let wss: WebSocketServer;
  let incoming: { yol: string; ileti: { t: string; text: string } }[];
  const oldDb = process.env.DB_PATH;
  const oldPort = process.env.WEB_PORT;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "ws-guncelleme-iste-"));
    process.env.DB_PATH = join(dir, "t.db");
    writeFileSync(
      join(dir, UPDATE_FILE),
      JSON.stringify({ kayitlar: [record("a"), record("b", false)], durum: { gorulen: [] } }),
    );
    incoming = [];
    wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise((r) => wss.once("listening", r));
    wss.on("connection", (s, req) => {
      s.on("message", (m) => incoming.push({ yol: req.url ?? "", ileti: JSON.parse(String(m)) }));
      s.send(JSON.stringify({ t: "gecmis", items: [], running: false, permissions: [] }));
    });
    process.env.WEB_PORT = String((wss.address() as AddressInfo).port - 1);
  });
  afterEach(async () => {
    process.env.DB_PATH = oldDb;
    process.env.WEB_PORT = oldPort;
    await new Promise((r) => wss.close(r));
    rmSync(dir, { recursive: true, force: true });
  });

  /** Gönderen, mesaj sunucuda işlenmeden döner; gelene kadar bekle. */
  const reach = async (n: number) => {
    for (let i = 0; i < 50 && incoming.length < n; i++) await new Promise((r) => setTimeout(r, 20));
  };
  const request = (id: string) =>
    POST(new Request("http://x", { method: "POST", body: JSON.stringify({ id }) }));

  it("öneriyi genel koordinatöre gönderir, İstendi kalıcı olur, ikinci kez göndermez", async () => {
    const r = await request("a");
    expect(r.status).toBe(200);
    const { requestedAt: requested } = (await r.json()) as { requestedAt: string };
    await reach(1);
    expect(incoming).toHaveLength(1);
    expect(incoming[0]!.yol).toBe("/sohbet");
    expect(incoming[0]!.ileti.t).toBe("gonder");
    expect(incoming[0]!.ileti.text).toBe(
      [
        "[workspace] Güncelleme önerisi uygulansın:",
        "Yeni `/loop` komutu",
        "Öneri: `/loop` ile tekrar",
        "Nerede: Toplantı > Günlük özet",
        "Kazanç: Daha az elle tetikleme",
        "Kaynak: https://example.com/changelog",
      ].join("\n"),
    );
    // Sayfa yenilenince okunan dosya.
    expect(readRequests()).toEqual({ a: requested });
    expect(JSON.parse(readFileSync(join(dir, UPDATE_REQUEST_FILE), "utf8"))).toEqual({
      requested: { a: requested },
      istenen: { a: requested },
    });

    const second = await request("a");
    expect(await second.json()).toMatchObject({
      ok: true,
      requestedAt: requested,
      alreadyRequested: true,
    });
    await reach(2);
    expect(incoming).toHaveLength(1);
  });

  it("aynı anda iki tıklama tek mesaj gönderir", async () => {
    const [x, y] = await Promise.all([request("a"), request("a")]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    await reach(2);
    expect(incoming).toHaveLength(1);
  });

  it("koordinatöre ulaşılamazsa İstendi yazılmaz", async () => {
    await new Promise((r) => wss.close(r));
    wss = new WebSocketServer({ noServer: true });
    expect((await request("a")).status).toBe(502);
    expect(readRequests()).toEqual({});
  });

  it("bilinmeyen ya da önerisiz kaydı reddeder", async () => {
    expect((await request("yok")).status).toBe(404);
    expect((await request("b")).status).toBe(400);
    expect(incoming).toHaveLength(0);
  });
});
