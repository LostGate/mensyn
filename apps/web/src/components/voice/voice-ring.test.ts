import { describe, expect, it } from "vitest";
import { readPlaybackSetting, generateImpulse, DEFAULT_PLAYBACK } from "./playback-chain";
import { VOICE_RING_WORKLET } from "./voice-ring";

interface Processor {
  mesaj: (m: unknown) => void;
  process: (g: unknown, c: Float32Array[][]) => boolean;
}

/** Worklet kaynağını sahte AudioWorklet ortamında çalıştırır. */
/** Worklet'in port'tan yolladıkları (son oluşturulan işlemci). */
let outgoing: unknown[] = [];

function processor(speed = 48_000, sourceSpeed = 24_000): Processor {
  outgoing = [];
  let ProcessorClass: (new (o: unknown) => Processor) | null = null;
  class Base {
    port = {
      onmessage: null as unknown,
      postMessage: (m: unknown) => {
        outgoing.push(m);
      },
    };
  }
  new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", VOICE_RING_WORKLET)(
    Base,
    (_name: string, s: new (o: unknown) => Processor) => (ProcessorClass = s),
    speed,
  );
  return new ProcessorClass!({ processorOptions: { sourceSpeed, preBufferSeconds: 0.06 } });
}

function signal(n: number): Int16Array {
  const x = new Int16Array(n);
  for (let i = 0; i < n; i++) x[i] = Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / 24_000));
  return x;
}

function play(p: Processor, frame: number): Float32Array {
  const out = new Float32Array(frame * 128);
  for (let k = 0; k < frame; k++) {
    const c = new Float32Array(128);
    p.process([], [[c]]);
    out.set(c, k * 128);
  }
  return out;
}

/** En büyük ikinci fark: dalga biçimindeki sıçrama (tık) ölçüsü. */
function spike(y: Float32Array): number {
  let m = 0;
  for (let i = 2; i < y.length; i++) m = Math.max(m, Math.abs(y[i]! - 2 * y[i - 1]! + y[i - 2]!));
  return m;
}

describe("ses halkası worklet", () => {
  it("düzensiz parçaları kesintisiz, 2 kat örneklemede çalar", () => {
    const p = processor();
    const x = signal(24_000);
    const sizes = [512, 766, 1024, 388, 2048, 650];
    for (let i = 0, k = 0; i < x.length; k++) {
      const n = sizes[k % sizes.length]!;
      p.mesaj({ t: "pcm", veri: x.slice(i, i + n) });
      i += n;
    }
    p.mesaj({ t: "son" });
    const y = play(p, 400);
    // 220 Hz sinüs, genlik 0,24: ideal ikinci fark ≈ 0,24·(2π·220/48000)² ≈ 5e-4.
    expect(spike(y.subarray(400, 47_000))).toBeLessThan(2e-3);
    const full = y.reduce((n, v) => n + (Math.abs(v) > 1e-4 ? 1 : 0), 0);
    expect(full).toBeGreaterThan(47_000);
  });

  it("ön tampon dolmadan çalmaz; alt taşmada sıçrama yapmaz", () => {
    const p = processor();
    const x = signal(4800);
    p.mesaj({ t: "pcm", veri: x.slice(0, 1000) }); // 41 ms < 60 ms
    expect(spike(play(p, 4))).toBe(0);
    p.mesaj({ t: "pcm", veri: x.slice(1000, 2400) });
    const a = play(p, 60); // tampon biter, ses söner
    p.mesaj({ t: "pcm", veri: x.slice(2400) });
    p.mesaj({ t: "son" });
    const b = play(p, 60);
    expect(spike(a)).toBeLessThan(0.02);
    expect(spike(b)).toBeLessThan(0.02);
  });

  it("temizle sesi kısa sönümle keser, sonra gelen yeni turu korur", () => {
    const p = processor();
    p.mesaj({ t: "pcm", veri: signal(12_000) });
    play(p, 30);
    p.mesaj({ t: "temizle" });
    p.mesaj({ t: "pcm", veri: signal(2400) });
    p.mesaj({ t: "son" });
    const y = play(p, 60);
    expect(spike(y)).toBeLessThan(0.02);
    // Eski turun kalan ~0,4 sn'si atıldı; yeni tur (0,1 sn = 4800 örnek) çalındı.
    const full = y.reduce((n, v) => n + (Math.abs(v) > 1e-3 ? 1 : 0), 0);
    expect(full).toBeGreaterThan(4000);
    expect(full).toBeLessThan(6000);
  });
});

describe("ses halkası doluluk bildirimi", () => {
  it("ses gelince dolu, tamamı çalınınca boş bildirir; yalnızca değişince", () => {
    const p = processor();
    play(p, 2);
    expect(outgoing).toEqual([]);
    p.mesaj({ t: "pcm", veri: signal(2400) }); // 100 ms
    play(p, 2);
    expect(outgoing).toEqual([{ t: "dolu", dolu: true }]);
    p.mesaj({ t: "son" });
    play(p, 80);
    expect(outgoing).toEqual([
      { t: "dolu", dolu: true },
      { t: "dolu", dolu: false },
    ]);
  });

  it("alt taşmada tampon boşalınca boş, yeni ses gelince yeniden dolu bildirir", () => {
    const p = processor();
    p.mesaj({ t: "pcm", veri: signal(2400) });
    play(p, 80);
    expect(outgoing.at(-1)).toEqual({ t: "dolu", dolu: false });
    p.mesaj({ t: "pcm", veri: signal(2400) });
    play(p, 1);
    expect(outgoing.at(-1)).toEqual({ t: "dolu", dolu: true });
  });
});

describe("çalma ayarı", () => {
  it("varsayılan: cihaz tonu açık, seviye 0,8", () => {
    expect(readPlaybackSetting(null)).toEqual({ filtre: true, seviye: 0.8 });
    expect(DEFAULT_PLAYBACK.seviye).toBe(0.8);
    expect(readPlaybackSetting('{"filtre":false,"seviye":0.5}')).toEqual({
      filtre: false,
      seviye: 0.5,
    });
    expect(readPlaybackSetting('{"seviye":7}').seviye).toBe(0.8);
  });

  it("impulse iki yansıma içerir ve kısa sürer", () => {
    const ir = generateImpulse(48_000);
    expect(ir.length).toBe(3360);
    expect(ir[Math.round(0.035 * 48_000)]).toBeCloseTo(0.11);
    expect(ir[Math.round(0.065 * 48_000)]).toBeCloseTo(0.07);
    expect(ir.reduce((n, v) => n + (v ? 1 : 0), 0)).toBe(2);
  });
});
