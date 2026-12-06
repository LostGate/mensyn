import { describe, expect, it } from "vitest";
import { NAV_STEP, navIndicatorLocation } from "./nav-indicator";

describe("kenar çubuğu seçim zemini", () => {
  it("sıraya göre öğe adımı kadar aşağı kayar; seçim yokken en üstte durur", () => {
    expect(NAV_STEP).toBe(34);
    expect(navIndicatorLocation(0)).toBe("translateY(0px)");
    expect(navIndicatorLocation(3)).toBe("translateY(102px)");
    expect(navIndicatorLocation(-1)).toBe("translateY(0px)");
  });
});
