import { describe, expect, it } from "vitest";
import { keepTheSame } from "./keep-same";

describe("keepTheSame", () => {
  it("hiçbir üye değişmediyse eski kaydı döndürür", () => {
    const prev = { a: { x: 1 }, b: { x: 2 } };
    expect(keepTheSame(prev, { a: { x: 1 }, b: { x: 2 } })).toBe(prev);
  });

  it("değişmeyen üyenin eski nesnesini korur, değişeni yeniler", () => {
    const prev = { a: { x: 1 }, b: { x: 2 } };
    const result = keepTheSame(prev, { a: { x: 1 }, b: { x: 3 } });
    expect(result).not.toBe(prev);
    expect(result.a).toBe(prev.a);
    expect(result.b).toEqual({ x: 3 });
  });

  it("eklenen ve çıkan üyeyi değişiklik sayar", () => {
    const prev: Record<string, { x: number } | undefined> = { a: { x: 1 } };
    expect(keepTheSame(prev, { a: { x: 1 }, b: undefined })).not.toBe(prev);
    expect(keepTheSame({ a: { x: 1 }, b: { x: 2 } }, { a: { x: 1 } })).toEqual({ a: { x: 1 } });
  });
});
