import { describe, expect, it } from "vitest";
import { paddingCropping } from "@/lib/motion";
import {
  CONTEXT_THRESHOLDS,
  CONTEXT_GRADIENT,
  contextRatio,
  paddingWidth,
  shortToken,
} from "./context-bar";

describe("bağlam çubuğu", () => {
  it("ölçek mutlak token: 300k ve üstü tam dolu, modelden bağımsız", () => {
    expect(CONTEXT_THRESHOLDS).toEqual({
      yesil: 150_000,
      orange: 200_000,
      orangeEnd: 250_000,
      tam: 300_000,
    });
    expect(contextRatio(150_000)).toBe(0.5);
    expect(contextRatio(300_000)).toBe(1);
    expect(contextRatio(450_000)).toBe(1);
    expect(contextRatio(-5)).toBe(0);
  });

  it("renk durakları: 150k'ya kadar yeşil, 200k–250k turuncu, 300k kırmızı", () => {
    expect(CONTEXT_GRADIENT).toBe(
      "linear-gradient(to right, var(--status-done) 50%, var(--status-waiting) 66.67%, var(--status-waiting) 83.33%, var(--status-error) 100%)",
    );
  });

  it("küçük artışlar da genişliği değiştirir (basamak yok)", () => {
    expect(paddingWidth(0)).toBe(0);
    expect(paddingWidth(0.001)).toBe(4); // görünür en küçük nokta
    expect(paddingWidth(0.183)).toBeCloseTo(18.3);
    expect(paddingWidth(0.184)).toBeGreaterThan(paddingWidth(0.183));
  });

  it("dolgu kırpmayla çizilir: gradyan izin tamamına yayılır, uç yuvarlak kalır", () => {
    expect(paddingCropping(25)).toBe("inset(0 75% 0 0 round 9999px)");
    expect(paddingCropping(100)).toBe("inset(0 0% 0 0 round 9999px)");
    expect(paddingCropping(140)).toBe("inset(0 0% 0 0 round 9999px)");
  });

  it("kısa sayı: kartta 142K / 50K / 1M biçiminde", () => {
    expect(shortToken(142_300)).toBe("142K");
    expect(shortToken(50_000)).toBe("50K");
    expect(shortToken(999_600)).toBe("1M");
    expect(shortToken(1_250_000)).toBe("1.3M");
    expect(shortToken(800)).toBe("800");
  });
});
