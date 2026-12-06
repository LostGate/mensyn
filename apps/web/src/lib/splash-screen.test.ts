import { describe, expect, it } from "vitest";
import { OPENING_SCREENS, openingName, openingConnections, resolveOpening } from "./splash-screen";

describe("açılış ekranı", () => {
  it("her ekran için açık ve koyu bağlantı verir; ortam sorgusu cihazı ve temayı ayırır", () => {
    const b = openingConnections("1");
    expect(b).toHaveLength(OPENING_SCREENS.length * 2);
    expect(new Set(b.map((x) => x.media)).size).toBe(b.length);
    const iphone14 = b.find((x) => x.url.startsWith("/acilis/1170x2532-koyu"));
    expect(iphone14?.media).toBe(
      "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and " +
        "(orientation: portrait) and (prefers-color-scheme: dark)",
    );
  });

  it("verdiği her bağlantının adı rotada çözülür", () => {
    for (const e of OPENING_SCREENS) {
      for (const theme of ["acik", "koyu"] as const) {
        expect(resolveOpening(openingName(e, theme))).toEqual({
          width: e.w * e.oran,
          height: e.h * e.oran,
          oran: e.oran,
          theme,
        });
      }
    }
  });

  it("listede olmayan boyut ya da biçim çizilmez", () => {
    expect(resolveOpening("9999x9999-koyu")).toBeNull();
    expect(resolveOpening("1170x2532-mor")).toBeNull();
    expect(resolveOpening("1170x2532")).toBeNull();
    expect(resolveOpening("../1170x2532-koyu")).toBeNull();
  });
});
