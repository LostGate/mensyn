import { describe, expect, it } from "vitest";
import { scrollWatcher } from "./scrolling";

describe("scrollWatcher", () => {
  it("seçim değişince kaydırır", () => {
    const k = scrollWatcher();
    expect(k("a:1")).toBe(true);
    expect(k("a:2")).toBe(true);
  });

  it("veri yenilenip aynı seçimle tekrar çağrılınca kaydırma konumunu korur", () => {
    const k = scrollWatcher();
    expect(k("a:1")).toBe(true);
    for (let poll = 0; poll < 5; poll++) expect(k("a:1")).toBe(false);
  });

  it("seçim yokken kaydırmaz, sonra aynı dosya yeniden seçilince kaydırır", () => {
    const k = scrollWatcher();
    expect(k(null)).toBe(false);
    expect(k("a:1")).toBe(true);
    expect(k(null)).toBe(false);
    expect(k("a:1")).toBe(true);
  });
});
