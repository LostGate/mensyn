import { describe, expect, it } from "vitest";
import { monthGrid, showToIso, showIsoTo, panelPlace } from "./date";

describe("Türkçe tarih alanı", () => {
  it("ISO ↔ gg.aa.yyyy", () => {
    expect(showIsoTo("2026-12-05")).toBe("05.12.2026");
    expect(showIsoTo("")).toBe("");
    expect(showToIso("5.12.2026")).toBe("2026-12-05");
    expect(showToIso("05/12/2026")).toBe("2026-12-05");
    expect(showToIso("5-1-2027")).toBe("2027-01-05");
  });
  it("gerçek olmayan ve eksik tarih reddedilir", () => {
    expect(showToIso("31.02.2026")).toBeNull();
    expect(showToIso("12.2026")).toBeNull();
    expect(showToIso("mm/dd/yyyy")).toBeNull();
  });
  it("ay ızgarası Pazartesiyle başlar, 42 gün", () => {
    const g = monthGrid(2026, 12); // 1 Aralık 2026 Salı
    expect(g).toHaveLength(42);
    expect(g[0]).toEqual({ iso: "2026-11-30", gun: 30, thisMonth: false });
    expect(g[1]).toEqual({ iso: "2026-12-01", gun: 1, thisMonth: true });
    expect(g.filter((x) => x.thisMonth)).toHaveLength(31);
  });
});

describe("takvim paneli alanı örtmez", () => {
  const noOverlap = (
    r: { left: number; right: number; top: number; bottom: number },
    h: number,
    g: number,
    y: number,
  ) => {
    const p = panelPlace(r, h, g, y);
    const ph = Math.min(h, p.maxHeight ?? h);
    const intersects =
      p.left < r.right && p.left + 264 > r.left && p.top < r.bottom && p.top + ph > r.top;
    expect(intersects).toBe(false);
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + ph).toBeLessThanOrEqual(y - 8);
    expect(p.left).toBeGreaterThanOrEqual(8);
    expect(p.left + 264).toBeLessThanOrEqual(g - 8);
    return p;
  };
  it("altta yer varsa altında", () => {
    expect(noOverlap({ left: 100, right: 300, top: 100, bottom: 130 }, 340, 1366, 689)).toEqual({
      left: 100,
      top: 136,
    });
  });
  it("altta yoksa üstünde", () => {
    expect(noOverlap({ left: 100, right: 300, top: 500, bottom: 530 }, 340, 1366, 689).top).toBe(
      154,
    );
  });
  it("ikisine de sığmazsa yanında (kartın içindeki alan, 1366×689)", () => {
    const p = noOverlap({ left: 240, right: 380, top: 300, bottom: 330 }, 352, 1366, 689);
    expect(p.left).toBe(386);
  });
  it("yan da yoksa geniş tarafta kendi içinde kayar", () => {
    const p = noOverlap({ left: 20, right: 370, top: 200, bottom: 230 }, 352, 390, 500);
    expect(p.maxHeight).toBeGreaterThan(0);
  });
});
