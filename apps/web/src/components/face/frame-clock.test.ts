import { describe, expect, it } from "vitest";
import {
  LINE_WIDTH,
  LINE_SECONDS,
  FRAME_MS,
  CARD_PHASE_SECONDS,
  bezier,
  drawLine,
  frameOrder,
  cardPhase,
  drawPulse,
  drawPing,
  drawHelper,
} from "./frame-clock";

/** Verilen tazeleme hızında 1 sn boyunca kaç kare çizildiği ve en uzun kare arası (tazeleme sayısı). */
function count(hz: number) {
  let accumulation = 0;
  let frame = 0;
  let gap = 0;
  let longest = 0;
  for (let i = 0; i < hz; i++) {
    const s = frameOrder(accumulation, 1000 / hz);
    accumulation = s.accumulation;
    gap++;
    if (s.draw) {
      frame++;
      longest = Math.max(longest, gap);
      gap = 0;
    }
  }
  return { frame, longest };
}

const el = () => ({ style: { transform: "", opacity: "" } }) as unknown as HTMLElement;

describe("kare saati", () => {
  it("her tazeleme hızında saniyede ~60 kare, düzenli aralıkla", () => {
    expect(count(179)).toEqual({ frame: 60, longest: 3 });
    expect(count(60).frame).toBe(60);
    expect(count(144).frame).toBeGreaterThanOrEqual(59);
    expect(count(144).longest).toBe(3);
    expect(count(240)).toEqual({ frame: 60, longest: 4 });
  });

  it("60 Hz altındaki ekranda her tazelemede çizer", () => {
    expect(count(30).frame).toBe(30);
  });

  it("uzun duraklamadan sonra kareleri art arda yetiştirmeye çalışmaz", () => {
    const s = frameOrder(0, 1000);
    expect(s.draw).toBe(true);
    expect(s.accumulation).toBeLessThanOrEqual(FRAME_MS);
  });
});

describe("bezier", () => {
  it("uçlar ve doğrusal eğri", () => {
    const f = bezier(0.42, 0, 0.58, 1);
    expect(f(0)).toBe(0);
    expect(f(1)).toBe(1);
    expect(f(0.5)).toBeCloseTo(0.5, 3);
    expect(bezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 3);
  });

  it("CSS ease-out eğrisi başta hızlı", () => {
    expect(bezier(0, 0, 0.2, 1)(0.25)).toBeGreaterThan(0.5);
  });
});

describe("gösterge çizimleri (eski CSS animasyonlarıyla aynı değerler)", () => {
  it("ping: başta 0,5 opak 1 kat, %75'te söner ve 2 kat, döngü 1,8 sn", () => {
    const e = el();
    drawPing(e, 0);
    expect(e.style.transform).toBe("scale(1)");
    expect(Number(e.style.opacity)).toBeCloseTo(0.5);
    drawPing(e, 1.8 * 0.8);
    expect(e.style.transform).toBe("scale(2)");
    expect(Number(e.style.opacity)).toBe(0);
    drawPing(e, 1.8);
    expect(e.style.transform).toBe("scale(1)");
  });

  it("nabız: 1 → 0,5 (1 sn) → 1 (2 sn)", () => {
    const e = el();
    drawPulse(e, 0);
    expect(Number(e.style.opacity)).toBeCloseTo(1);
    drawPulse(e, 1);
    expect(Number(e.style.opacity)).toBeCloseTo(0.5);
    drawPulse(e, 1.999);
    expect(Number(e.style.opacity)).toBeCloseTo(1, 2);
  });

  it("çizgi: 2,6 sn'de sabit hızla tam dışarıdan girer, tam dışarı çıkar; uçlarda solar", () => {
    const e = el();
    const x = () => Number(e.style.transform.match(/-?[\d.]+/)?.[0]);
    const path = 100 + 100 / LINE_WIDTH;
    drawLine(e, 0);
    expect(e.style.transform).toBe("translateX(-100%)");
    expect(Number(e.style.opacity)).toBe(0);
    // Sabit hız: çeyrek, yarı ve üç çeyrekte yol eşit adımlarla artar.
    drawLine(e, LINE_SECONDS / 4);
    expect(x()).toBeCloseTo(-100 + path / 4, 3);
    drawLine(e, LINE_SECONDS / 2);
    expect(x()).toBeCloseTo(-100 + path / 2, 3);
    expect(Number(e.style.opacity)).toBe(1);
    drawLine(e, (LINE_SECONDS * 3) / 4);
    expect(x()).toBeCloseTo(-100 + (path * 3) / 4, 3);
    drawLine(e, LINE_SECONDS - 1e-9);
    expect(x()).toBeCloseTo(100 / LINE_WIDTH, 3);
    expect(Number(e.style.opacity)).toBeCloseTo(0, 3);
  });

  it("kart fazı: sıra başına 0,37 sn; aynı anda iki kartın ışığı farklı yerde", () => {
    expect(cardPhase(0)).toBe(0);
    expect(cardPhase(3)).toBeCloseTo(3 * CARD_PHASE_SECONDS);
    const a = el();
    const b = el();
    drawLine(a, 1 + cardPhase(0));
    drawLine(b, 1 + cardPhase(1));
    expect(a.style.transform).not.toBe(b.style.transform);
  });

  it("yardımcı noktası gecikmesini bekler, sonra 0,35/0,8 ile 1/1 arasında atar", () => {
    const e = el();
    drawHelper(e, 0.1, 0.15);
    expect(e.style.opacity).toBe("");
    drawHelper(e, 0.15, 0.15);
    expect(Number(e.style.opacity)).toBeCloseTo(0.35);
    expect(e.style.transform).toBe("scale(0.8)");
    drawHelper(e, 0.75, 0.15);
    expect(Number(e.style.opacity)).toBeCloseTo(1);
  });
});
