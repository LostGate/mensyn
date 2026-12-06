import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { dictationConnection, type DictationWord } from "./dictation";
import { VoiceError } from "./elevenlabs";

class FakeWs extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  giden: unknown[] = [];
  send(m: string) {
    this.giden.push(JSON.parse(m));
  }
}

function fakeWord(result: Promise<string>) {
  const s = {
    parts: [] as Buffer[],
    kapandi: false,
    kismi: (_m: string) => {},
    gonder(pcm: Buffer) {
      s.parts.push(pcm);
    },
    bitir: () => result,
    kapat() {
      s.kapandi = true;
    },
  };
  return s;
}

const log = { warn: () => {} };
const wait = () => new Promise((r) => setTimeout(r, 0));

describe("dikteBaglantisi", () => {
  it("sesi Scribe oturumuna aktarır, kesinleşen metni döndürür", async () => {
    const ws = new FakeWs();
    const word = fakeWord(Promise.resolve("Merhaba dünya"));
    dictationConnection(ws as never, {
      log,
      hasKey: () => true,
      soz: (partial) => {
        word.kismi = partial;
        return word as DictationWord;
      },
    });
    expect(ws.giden[0]).toEqual({ t: "hazir", etkin: true });
    ws.emit("message", Buffer.from(JSON.stringify({ t: "basla" })), false);
    ws.emit("message", Buffer.alloc(3200), true);
    ws.emit("message", Buffer.alloc(3), true); // tek bayt sayısı atılır
    word.kismi("Merha");
    ws.emit("message", Buffer.from(JSON.stringify({ t: "bitti" })), false);
    await wait();
    expect(word.parts).toHaveLength(1);
    expect(ws.giden).toContainEqual({ t: "kismi", metin: "Merha" });
    expect(ws.giden.at(-1)).toEqual({ t: "metin", metin: "Merhaba dünya" });
  });

  it("anahtar yoksa ve servis hata verirse hata türünü bildirir", async () => {
    const ws = new FakeWs();
    dictationConnection(ws as never, {
      log,
      hasKey: () => false,
      soz: () => {
        throw new VoiceError("ELEVENLABS_API_KEY tanımlı değil", "anahtar");
      },
    });
    expect(ws.giden[0]).toEqual({ t: "hazir", etkin: false });
    ws.emit("message", JSON.stringify({ t: "basla" }), false);
    expect(ws.giden.at(-1)).toMatchObject({ t: "hata", tur: "anahtar" });

    const ws2 = new FakeWs();
    dictationConnection(ws2 as never, {
      log,
      soz: () => fakeWord(Promise.reject(new VoiceError("STT zaman aşımı", "ag"))) as DictationWord,
    });
    ws2.emit("message", JSON.stringify({ t: "basla" }), false);
    ws2.emit("message", JSON.stringify({ t: "bitti" }), false);
    await wait();
    expect(ws2.giden.at(-1)).toMatchObject({ t: "hata", tur: "ag" });
  });

  it("iptal ve bağlantı kapanışı oturumu kapatır", () => {
    const ws = new FakeWs();
    const s1 = fakeWord(Promise.resolve(""));
    const s2 = fakeWord(Promise.resolve(""));
    const queued = [s1, s2];
    dictationConnection(ws as never, { log, soz: () => queued.shift() as DictationWord });
    ws.emit("message", JSON.stringify({ t: "basla" }), false);
    ws.emit("message", JSON.stringify({ t: "iptal" }), false);
    expect(s1.kapandi).toBe(true);
    ws.emit("message", JSON.stringify({ t: "basla" }), false);
    ws.emit("close");
    expect(s2.kapandi).toBe(true);
  });
});
