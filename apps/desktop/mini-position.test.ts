import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { limit, startPosition } = require("./mini-position.cjs") as {
  limit: (k: Dot, b: Size, a: Area) => Dot;
  startPosition: (k: Partial<Dot> | null, b: Size, a: Area[]) => Dot;
};

type Dot = { x: number; y: number };
type Size = { width: number; height: number };
type Area = Dot & Size;

const size = { width: 168, height: 48 };
const main = { x: 0, y: 0, width: 1920, height: 1040 };
const second = { x: 1920, y: 0, width: 1366, height: 728 };

describe("mini görselleştirici konumu", () => {
  it("kayıt yoksa ya da bozuksa birincil ekranın sağ altı, görev çubuğunun üstünde", () => {
    // 1920×1080, alttaki 40 px görev çubuğu çalışma alanının dışında.
    expect(startPosition(null, size, [main])).toEqual({ x: 1920 - 168 - 8, y: 1040 - 48 - 8 });
    expect(startPosition({ x: Number.NaN, y: 5 }, size, [main])).toEqual({ x: 1744, y: 984 });
  });

  it("birincil ekran solda değilse ve görev çubuğu üstteyse de kendi çalışma alanının sağ altı", () => {
    const onRight = { x: 1920, y: 48, width: 1536, height: 816 }; // 1920×1080 @125 %, görev çubuğu üstte
    expect(startPosition(null, size, [onRight, main])).toEqual({
      x: 1920 + 1536 - 168 - 8,
      y: 48 + 816 - 48 - 8,
    });
  });

  it("pencere dışına taşmaz", () => {
    expect(limit({ x: -40, y: 2000 }, size, main)).toEqual({ x: 0, y: 1040 - 48 });
    expect(limit({ x: 1900, y: -3 }, size, main)).toEqual({ x: 1920 - 168, y: 0 });
  });

  it("kayıtlı konum kendi ekranında kalır, sökülen ekrandaysa birincile çekilir", () => {
    expect(startPosition({ x: 2500, y: 300 }, size, [main, second])).toEqual({ x: 2500, y: 300 });
    expect(startPosition({ x: 2500, y: 300 }, size, [main])).toEqual({ x: 1920 - 168, y: 300 });
  });
});
