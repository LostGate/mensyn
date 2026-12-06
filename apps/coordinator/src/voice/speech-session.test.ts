// SozOturumu: yerel sahte Scribe sunucusuyla uzun söz (ara commit) ve hata durumları.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { WordSession } from "./elevenlabs";

interface Incoming {
  message_type: string;
  audio_base_64: string;
  commit: boolean;
}

let wss: WebSocketServer;
let url: string;
let client: Promise<WebSocket>;
const incoming: Incoming[] = [];

beforeEach(async () => {
  process.env.ELEVENLABS_API_KEY = "test";
  incoming.length = 0;
  wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>((r) => wss.once("listening", () => r()));
  const address = wss.address() as { port: number };
  url = `ws://127.0.0.1:${address.port}/stt`;
  client = new Promise((r) =>
    wss.once("connection", (ws) => {
      ws.on("message", (d) => incoming.push(JSON.parse(String(d)) as Incoming));
      r(ws);
    }),
  );
});

afterEach(async () => {
  for (const c of wss.clients) c.terminate();
  await new Promise<void>((r) => wss.close(() => r()));
});

const sendChunk = (ws: WebSocket, m: object) => ws.send(JSON.stringify(m));
/** 100 ms'lik 16 kHz PCM16 parça. */
const part = () => Buffer.alloc(3200);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitMessage(n: number): Promise<void> {
  for (let i = 0; i < 100 && incoming.length < n; i++) await wait(10);
}

describe("SozOturumu", () => {
  it("uzun sözde Scribe'ın kendiliğinden commit'lerini biriktirir, oturumu kapatmaz", async () => {
    const partials: string[] = [];
    const word = new WordSession((m) => partials.push(m), url);
    const ws = await client;
    word.gonder(part());
    await waitMessage(1);
    // ~36 sn'de Scribe kendiliğinden commit eder; söz sürer.
    sendChunk(ws, { message_type: "committed_transcript", text: "İlk uzun bölüm." });
    await wait(20);
    expect(ws.readyState).toBe(ws.OPEN);
    word.gonder(part());
    await waitMessage(2);
    sendChunk(ws, { message_type: "partial_transcript", text: "ikinci" });
    await wait(20);
    expect(partials.at(-1)).toBe("İlk uzun bölüm. ikinci");
    sendChunk(ws, { message_type: "committed_transcript", text: "İkinci bölüm." });
    word.gonder(part());
    await waitMessage(3);

    const result = word.bitir(2000);
    await waitMessage(4);
    expect(incoming.at(-1)?.commit).toBe(true);
    sendChunk(ws, { message_type: "committed_transcript", text: "Son kısım." });
    await expect(result).resolves.toBe("İlk uzun bölüm. İkinci bölüm. Son kısım.");
  });

  it("küçük kareleri 100 ms'lik parçalarda yollar", async () => {
    const word = new WordSession(() => {}, url);
    await client;
    for (let i = 0; i < 10; i++) word.gonder(Buffer.alloc(1024)); // 32 ms'lik VAD kareleri
    await waitMessage(3);
    expect(incoming.length).toBe(2); // 4 kare = 4096 bayt ≥ 3200
    expect(incoming.every((g) => Buffer.from(g.audio_base_64, "base64").length >= 3200)).toBe(true);
    word.kapat();
  });

  it("ara commit sonrası boş commit'e gelen boş sonuçta eldekini verir", async () => {
    const word = new WordSession(() => {}, url);
    const ws = await client;
    word.gonder(part());
    await waitMessage(1);
    sendChunk(ws, { message_type: "committed_transcript", text: "Tamamı bu." });
    await wait(20);
    const result = word.bitir(2000);
    await waitMessage(2);
    sendChunk(ws, { message_type: "commit_throttled", error: "no audio" });
    await expect(result).resolves.toBe("Tamamı bu.");
  });

  it("bağlantı sonuçtan önce kapanırsa zaman aşımını beklemez", async () => {
    const word = new WordSession(() => {}, url);
    const ws = await client;
    word.gonder(part());
    await waitMessage(1);
    ws.close();
    await wait(30);
    const bas = Date.now();
    await expect(word.bitir(5000)).rejects.toThrow(/closed/);
    expect(Date.now() - bas).toBeLessThan(1000);
  });

  it("adında 'error' geçmeyen hata türlerini de hata sayar; eldeki metni korur", async () => {
    const word = new WordSession(() => {}, url);
    const ws = await client;
    word.gonder(part());
    await waitMessage(1);
    sendChunk(ws, { message_type: "committed_transcript", text: "Elde olan." });
    word.gonder(part());
    await waitMessage(2);
    const result = word.bitir(2000);
    sendChunk(ws, { message_type: "session_time_limit_exceeded", error: "limit" });
    await expect(result).resolves.toBe("Elde olan.");
  });

  it("kota hatası kredi türündedir", async () => {
    const word = new WordSession(() => {}, url);
    const ws = await client;
    word.gonder(part());
    await waitMessage(1);
    const result = word.bitir(2000);
    sendChunk(ws, { message_type: "quota_exceeded", error: "out" });
    await expect(result).rejects.toMatchObject({ tur: "kredi" });
  });
});
