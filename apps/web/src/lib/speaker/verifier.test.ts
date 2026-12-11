import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  activeThreshold,
  fbank,
  trim,
  readSpeaker,
  cosine,
  center,
  normalize,
  DEFAULT_THRESHOLD,
} from "./verifier";

function sine(f: number, seconds: number, amplitude = 0.3): Float32Array {
  const y = new Float32Array(Math.round(16_000 * seconds));
  for (let i = 0; i < y.length; i++) y[i] = amplitude * Math.sin((2 * Math.PI * f * i) / 16_000);
  return y;
}

describe("konuşmacı doğrulayıcı", () => {
  it("fbank: 25/10 ms kareler, 80 mel, zaman ortalaması sıfır; tepe doğru filtrede", () => {
    const { veri: data, frame } = fbank(sine(1000, 1));
    expect(frame).toBe(98);
    expect(data.length).toBe(98 * 80);
    for (const m of [0, 40, 79]) {
      let s = 0;
      for (let t = 0; t < frame; t++) s += data[t * 80 + m]!;
      expect(Math.abs(s / frame)).toBeLessThan(1e-4);
    }
    // Ortalama çıkarılmadan önceki enerji: 1 kHz'e denk gelen mel filtresi en güçlü olmalı.
    const single = fbank(new Float32Array([...sine(1000, 0.5), ...new Float32Array(8000)]));
    let best = 0;
    for (let m = 1; m < 80; m++)
      if (single.veri[10 * 80 + m]! > single.veri[10 * 80 + best]!) best = m;
    const mel = (f: number) => 1127 * Math.log(1 + f / 700);
    const expected = Math.round((mel(1000) - mel(20)) / ((mel(8000) - mel(20)) / 81)) - 1;
    expect(Math.abs(best - expected)).toBeLessThanOrEqual(1);
  });

  it("sessiz baş ve son kırpılır, uzun söz 5 sn'ye iner", () => {
    const y = new Float32Array([
      ...new Float32Array(16_000),
      ...sine(300, 1),
      ...new Float32Array(8000),
    ]);
    const k = trim(y);
    expect(k.length).toBeGreaterThan(15_000);
    expect(k.length).toBeLessThan(17_000);
    expect(trim(sine(300, 12)).length).toBe(16_000 * 5);
  });

  it("merkez ve kosinüs birim uzunlukta çalışır", () => {
    const a = normalize(Float32Array.from([1, 0, 0]));
    const b = normalize(Float32Array.from([0, 1, 0]));
    expect(cosine(a, a)).toBeCloseTo(1);
    expect(cosine(a, b)).toBeCloseTo(0);
    expect(cosine(center([a, b]), a)).toBeCloseTo(Math.SQRT1_2);
  });

  it("kısa sözde eşik gevşer", () => {
    expect(activeThreshold(0.45, 16_000)).toBeCloseTo(0.4);
    expect(activeThreshold(0.45, 16_000 * 2)).toBeCloseTo(0.45);
    // 0,3–0,8 sn ("evet", "dur"): sabit düşük eşik; yakında uzun söz doğrulandıysa daha düşük.
    expect(activeThreshold(0.45, 8000)).toBeCloseTo(0.3);
    expect(activeThreshold(0.45, 8000, true)).toBeCloseTo(0.25);
    // Kullanıcı eşiği daha düşükse o geçerli.
    expect(activeThreshold(0.2, 8000)).toBeCloseTo(0.2);
  });

  it("tanıtma kaydı okunur; bozuk ya da boşsa yok sayılır", () => {
    expect(readSpeaker(null)).toBeNull();
    expect(readSpeaker('{"gommeler":[]}')).toBeNull();
    expect(readSpeaker('{"gommeler":[[1,0]],"esik":7}')).toEqual({
      gommeler: [[1, 0]],
      esik: DEFAULT_THRESHOLD,
      acik: true,
    });
    expect(readSpeaker('{"gommeler":[[1]],"esik":0.6,"acik":false}')?.acik).toBe(false);
  });
});

describe("konuşmacı modeli rotası", () => {
  it("veri\modeller altındaki modeli sunar (indirilmiş hâl)", async () => {
    const root = mkdtempSync(join(tmpdir(), "konusmaci-"));
    mkdirSync(join(root, "modeller"));
    writeFileSync(
      join(root, "modeller", "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx"),
      Buffer.from([1, 2, 3]),
    );
    const old = process.env.DB_PATH;
    process.env.DB_PATH = join(root, "workspace.db");
    try {
      const { GET } = await import("../../app/api/voice/model/speaker/route");
      const res = await GET();
      expect(res.status).toBe(200);
      expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 2, 3]);
    } finally {
      process.env.DB_PATH = old;
    }
  });
});
