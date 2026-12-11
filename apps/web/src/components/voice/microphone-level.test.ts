import { describe, expect, it } from "vitest";
import { MAX_GAIN, TARGET_RMS, MICROPHONE_LEVEL_WORKLET } from "./microphone-level";

interface Processor {
  port: { onmessage: ((e: { data: unknown }) => void) | null };
  process: (g: Float32Array[][], c: Float32Array[][]) => boolean;
}

function processor(speed = 48_000): { p: Processor; gains: number[] } {
  let ProcessorClass: (new () => Processor) | null = null;
  const gains: number[] = [];
  class Base {
    port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (m: { kazanc: number }) => gains.push(m.kazanc),
    };
  }
  new Function(
    "AudioWorkletProcessor",
    "registerProcessor",
    "sampleRate",
    MICROPHONE_LEVEL_WORKLET,
  )(Base, (_name: string, s: new () => Processor) => (ProcessorClass = s), speed);
  return { p: new ProcessorClass!(), gains };
}

/** `sn` saniyelik sinüsü 128'lik bloklarla işler; çıkışı döndürür. */
function handleMessage(
  p: Processor,
  amplitude: number,
  seconds: number,
  speed = 48_000,
): Float32Array {
  const n = Math.round((speed * seconds) / 128) * 128;
  const out = new Float32Array(n);
  for (let o = 0; o < n; o += 128) {
    const g = new Float32Array(128);
    for (let i = 0; i < 128; i++)
      g[i] = amplitude * Math.sin((2 * Math.PI * 220 * (o + i)) / speed);
    const c = new Float32Array(128);
    p.process([[g]], [[c]]);
    out.set(c, o);
  }
  return out;
}

const rmsInt16 = (y: Float32Array) => {
  let t = 0;
  for (const v of y) t += v * v;
  return Math.sqrt(t / y.length) * 32768;
};

describe("mikrofon seviye worklet", () => {
  it("kısık konuşmayı hedef düzeye yükseltir (−38 dBFS → ≈ −21 dBFS)", () => {
    const { p } = processor();
    const amplitude = (500 * Math.SQRT2) / 32768; // RMS 500 (int16)
    const y = handleMessage(p, amplitude, 3);
    const last = rmsInt16(y.subarray(y.length - 48_000));
    expect(last).toBeGreaterThan(TARGET_RMS * 0.9);
    expect(last).toBeLessThan(TARGET_RMS * 1.1);
  });

  it("yeterince yüksek sesi büyütmez, kırpmaz", () => {
    const { p } = processor();
    const amplitude = (6000 * Math.SQRT2) / 32768;
    const y = handleMessage(p, amplitude, 2);
    expect(rmsInt16(y.subarray(y.length - 48_000))).toBeCloseTo(6000, -2);
    // Başlangıçta 80 ms pencere dolana dek kazanç kısa süre 1'i hafifçe aşabilir; sonra aşmaz.
    const persistent = y.subarray(9600);
    expect(Math.max(...persistent.map(Math.abs))).toBeLessThanOrEqual(amplitude + 1e-6);
  });

  it("çok kısık gürültüde kazanç sınırı aşılmaz", () => {
    const { p, gains } = processor();
    handleMessage(p, (20 * Math.SQRT2) / 32768, 4);
    expect(Math.max(...gains)).toBeLessThanOrEqual(MAX_GAIN + 1e-9);
  });

  it("seslendirme çalarken (dondur) kazanç yükselmez, sonra yükselir", () => {
    const { p, gains } = processor();
    p.port.onmessage!({ data: { t: "dondur", acik: true } });
    handleMessage(p, (300 * Math.SQRT2) / 32768, 2);
    expect(Math.max(...gains)).toBeCloseTo(1);
    p.port.onmessage!({ data: { t: "dondur", acik: false } });
    handleMessage(p, (300 * Math.SQRT2) / 32768, 2);
    expect(gains.at(-1)!).toBeGreaterThan(5);
  });

  it("kazanç değişirken çıkışta basamak (tık) olmaz", () => {
    const { p } = processor();
    handleMessage(p, (300 * Math.SQRT2) / 32768, 1);
    // Ani yüksek ses: kazanç hızla düşer ama blok içinde rampayla.
    const y = handleMessage(p, (8000 * Math.SQRT2) / 32768, 0.2);
    let m = 0;
    for (let i = 1; i < y.length; i++) m = Math.max(m, Math.abs(y[i]! - y[i - 1]!));
    expect(m).toBeLessThan(0.2);
  });
});
