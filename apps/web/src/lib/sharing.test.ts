import { WebSocketServer } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { originAllowed, sharingText, sendToChat } from "./sharing";

describe("paylaşım metni", () => {
  it("başlık, metin ve bağlantıyı bir kez yazar", () => {
    expect(
      sharingText({ baslik: "Robot kol", metin: "Şuna bak https://instagram.com/p/x", url: "" }),
    ).toBe("Telefondan paylaşıldı:\nRobot kol\nŞuna bak\nhttps://instagram.com/p/x");
    expect(sharingText({ url: "https://a.com" })).toBe("Telefondan paylaşıldı:\nhttps://a.com");
    expect(sharingText({})).toBe("Telefondan paylaşıldı.");
  });
});

describe("sohbete gönderme (uçtan uca, sahte koordinatör)", () => {
  let wss: WebSocketServer | null = null;
  afterEach(() => wss?.close());

  it("sohbet ws'sine yerel kökenle bağlanır, geçmişten sonra gonder yollar", async () => {
    const webPort = 45000 + Math.floor(Math.random() * 1000);
    const incoming: { origin?: string; mesaj?: unknown } = {};
    wss = new WebSocketServer({ port: webPort + 1 });
    wss.on("connection", (ws, req) => {
      incoming.origin = req.headers.origin;
      ws.send(JSON.stringify({ t: "gecmis", items: [], permissions: [], running: false }));
      ws.on("message", (d) => (incoming.mesaj = JSON.parse(String(d))));
    });
    await sendToChat(
      "Telefondan paylaşıldı:\nhttps://a.com",
      [{ name: "a.png", path: "2026-09/x-a.png", size: 3, mime: "image/png" }],
      webPort,
    );
    await new Promise((r) => setTimeout(r, 100));
    expect(incoming.origin).toBe(`http://127.0.0.1:${webPort}`);
    expect(incoming.mesaj).toEqual({
      t: "gonder",
      text: "Telefondan paylaşıldı:\nhttps://a.com",
      attachments: [{ name: "a.png", path: "2026-09/x-a.png", size: 3, mime: "image/png" }],
    });
  });

  it("koordinatör yoksa hata verir", async () => {
    await expect(sendToChat("x", [], 1)).rejects.toThrow();
  });
});

describe("köken denetimi", () => {
  it("köken yoksa (Kestirmeler) ya da aynıysa (PWA) kabul, başka siteyse red", () => {
    expect(originAllowed(null, "home-pc-1.tail0000.ts.net")).toBe(true);
    expect(originAllowed("https://home-pc-1.tail0000.ts.net", "home-pc-1.tail0000.ts.net")).toBe(
      true,
    );
    expect(originAllowed("https://kotu.example", "127.0.0.1:4100")).toBe(false);
    expect(originAllowed("null", "127.0.0.1:4100")).toBe(false);
  });
});
