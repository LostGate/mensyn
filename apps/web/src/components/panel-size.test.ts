import { describe, expect, it } from "vitest";
import { EDGE, CHAT_MIN, panelScript, limit } from "./panel-size";

describe("panel genişlikleri", () => {
  it("sınırlar dışına çıkmaz", () => {
    expect(limit(150, EDGE.min, EDGE.max)).toBe(EDGE.min);
    expect(limit(999, EDGE.min, EDGE.max)).toBe(EDGE.max);
    expect(limit(301.6, EDGE.min, EDGE.max)).toBe(302);
    // Pencere çok darsa üst sınır alttan küçük kalır: alt sınır kazanır.
    expect(limit(500, CHAT_MIN, 300)).toBe(CHAT_MIN);
  });

  it("ilk boyama betiği saklanan değerleri sınırlayarak uygular", () => {
    const repo: Record<string, string> = { "ws-kenar-w": "9000", "ws-sohbet-w": "120" };
    const style: Record<string, string> = {};
    const document = {
      documentElement: { style: { setProperty: (k: string, v: string) => (style[k] = v) } },
    };
    const localStorage = { getItem: (k: string) => repo[k] ?? null };
    new Function("document", "localStorage", panelScript)(document, localStorage);
    expect(style).toEqual({ "--kenar-w": `${EDGE.max}px`, "--sohbet-w": `${CHAT_MIN}px` });
  });

  it("saklanan değer yoksa hiçbir şey yazmaz (varsayılan düzen)", () => {
    const style: Record<string, string> = {};
    const document = {
      documentElement: { style: { setProperty: (k: string, v: string) => (style[k] = v) } },
    };
    new Function("document", "localStorage", panelScript)(document, { getItem: () => null });
    expect(style).toEqual({});
  });
});
