import { describe, expect, it } from "vitest";
import { NAV_STEP } from "./nav-indicator";
import { betweenShift, reorder } from "./project-list";

describe("proje listesi sıralama", () => {
  it("öğeyi yeni yerine taşır", () => {
    expect(reorder(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(reorder(["a", "b", "c", "d"], 3, 1)).toEqual(["a", "d", "b", "c"]);
  });

  it("aşağı sürüklerken aradakiler yukarı, yukarı sürüklerken aşağı kayar", () => {
    expect([0, 1, 2, 3].map((i) => betweenShift(i, 0, 2))).toEqual([0, -NAV_STEP, -NAV_STEP, 0]);
    expect([0, 1, 2, 3].map((i) => betweenShift(i, 3, 1))).toEqual([0, NAV_STEP, NAV_STEP, 0]);
    expect([0, 1, 2].map((i) => betweenShift(i, 1, 1))).toEqual([0, 0, 0]);
  });
});
