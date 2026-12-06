import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../logger";
import { VoiceSession, type VoiceBrain } from "./voice-session";
import { DIAGNOSE_MAX, DiagnoseRecord, wavTitle } from "./diagnostic-log";

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ses-kayit-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("tanı kaydı", () => {
  it("WAV + JSON yazar, en fazla 20 tur ve 24 saat tutar", () => {
    let t = Date.parse("2026-09-27T10:00:00Z");
    const k = new DiagnoseRecord(dir, () => t);
    for (let i = 0; i < DIAGNOSE_MAX + 3; i++) {
      t += 1000;
      const tur = k.basla();
      tur.voice(Buffer.alloc(3200));
      tur.bitir({ metin: `söz ${i}`, sttMs: 120 });
    }
    const wav = readdirSync(dir).filter((f) => f.endsWith(".wav"));
    expect(wav).toHaveLength(DIAGNOSE_MAX);
    const son = wav.sort().at(-1)!;
    const b = readFileSync(join(dir, son));
    expect(b.subarray(0, 44)).toEqual(wavTitle(3200));
    expect(JSON.parse(readFileSync(join(dir, son.replace(".wav", ".json")), "utf8"))).toMatchObject(
      {
        metin: `söz ${DIAGNOSE_MAX + 2}`,
        sttMs: 120,
        sureSn: 0.1,
      },
    );
    // 24 saatten eski dosyalar silinir
    const old = (Date.now() - 25 * 3600_000) / 1000;
    for (const f of readdirSync(dir)) utimesSync(join(dir, f), old, old);
    new DiagnoseRecord(dir).clear();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("sessiz tur yazılmaz", () => {
    expect(new DiagnoseRecord(dir).basla().bitir({ metin: "", sttMs: null })).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("oturum yalnızca istemci tanı modunu açınca kaydeder", async () => {
    const brain: VoiceBrain = {
      calisiyor: false,
      gonder: () => {},
      subscribe: () => () => {},
      stopTurn: vi.fn(async () => {}),
    };
    const session = new VoiceSession({
      beyin: brain,
      log,
      sendChunk: () => {},
      sendVoice: () => {},
      soz: () => ({
        gonder: vi.fn(),
        bitir: vi.fn(async () => "kapanmadı kapanmadı"),
        kapat: vi.fn(),
      }),
      voice: async () => 0,
      kredi: async () => null,
      tani: new DiagnoseRecord(dir),
    });
    await session.client({ t: "basla" });
    session.voice(Buffer.alloc(640));
    await session.client({ t: "bitti" });
    expect(readdirSync(dir)).toEqual([]);

    await session.client({ t: "tani", acik: true });
    await session.client({ t: "basla" });
    session.voice(Buffer.alloc(640));
    await session.client({ t: "bitti" });
    const json = readdirSync(dir).filter((f) => f.endsWith(".json"));
    expect(json).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(dir, json[0]!), "utf8")).metin).toBe("kapanmadı kapanmadı");
    session.kapat();
  });
});
