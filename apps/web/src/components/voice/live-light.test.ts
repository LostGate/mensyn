import { describe, expect, it } from "vitest";
import {
  BAND,
  STATES,
  bandLevels,
  fibonacciSphere,
  hexRgb,
  radius,
  type LightStatus,
} from "./live-light";

describe("sesli mod küresi", () => {
  it("noktalar birim küre üzerinde ve eşit dağılımlı", () => {
    const p = fibonacciSphere(500);
    let topHalf = 0;
    for (let i = 0; i < 500; i++) {
      const r = Math.hypot(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
      expect(r).toBeCloseTo(1, 5);
      if (p[i * 3 + 1]! > 0) topHalf++;
    }
    expect(topHalf).toBe(250);
  });

  it("her durumun hareket parametresi var; kapalıyken görünmez, açıkken görünür", () => {
    const states: LightStatus[] = [
      "kapali",
      "hazirlaniyor",
      "dinliyor",
      "yaziya",
      "dusunuyor",
      "konusuyor",
    ];
    for (const d of states) expect(STATES[d]).toBeDefined();
    expect(STATES.kapali.gorunur).toBe(0);
    expect(STATES.dinliyor.gorunur).toBe(1);
    // Konuşurken marka rengine ısınır, dinlerken daha nötr.
    expect(STATES.konusuyor.sicak).toBeGreaterThan(STATES.dinliyor.sicak);
    // Düşünürken burulur, dinlerken burulmaz.
    expect(STATES.dusunuyor.burulma).toBeGreaterThan(0);
    expect(STATES.dinliyor.burulma).toBe(0);
  });

  it("ses düzeyi küreyi büyütür; sessizken yarıçap sabite yakın", () => {
    const silent = new Float32Array(BAND);
    const high = new Float32Array(BAND).fill(1);
    const h = STATES.konusuyor;
    expect(radius(h, 0, 0, high, 1)).toBeGreaterThan(radius(h, 0, 0, silent, 0) + 0.2);
    expect(Math.abs(radius(STATES.dusunuyor, 0.3, 1.2, silent, 0) - 1)).toBeLessThan(0.05);
  });

  it("frekans verisini 0–1 bantlara böler", () => {
    const band = new Float32Array(BAND);
    bandLevels(new Uint8Array(256).fill(255), band);
    for (const v of band) expect(v).toBe(1);
    bandLevels(new Uint8Array(256), band);
    for (const v of band) expect(v).toBe(0);
    bandLevels([], band);
    for (const v of band) expect(v).toBe(0);
  });

  it("renk belirtecini çözer, bozuk değerde griye düşer", () => {
    expect(hexRgb("#d66e4c")).toEqual([214, 110, 76]);
    expect(hexRgb("#fff")).toEqual([255, 255, 255]);
    expect(hexRgb("oklch(0.5 0 0)")).toEqual([128, 128, 128]);
  });
});
