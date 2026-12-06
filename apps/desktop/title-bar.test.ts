import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import * as titleBar from "./title-bar.cjs";

const { TITLE_HEIGHT, THEME_SOURCE, titleOverlay, windowFrame } = titleBar;
const root = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("titleOverlay", () => {
  it("pencere düğmeleri uygulama zemininin renginde", () => {
    expect(titleOverlay(true)).toEqual({ color: "#191919", symbolColor: "#dcdcdc", height: 36 });
    expect(titleOverlay(false)).toEqual({ color: "#ffffff", symbolColor: "#3d3d3d", height: 36 });
  });

  it("renkler globals.css paletinde var (yeni renk yok)", () => {
    const css = read("apps/web/src/app/globals.css").toLowerCase();
    for (const dark of [true, false]) {
      const o = titleOverlay(dark);
      expect(css).toContain(o.color);
      expect(css).toContain(o.symbolColor);
    }
  });

  it("ek temada şerit o temanın zemininde; bilinmeyen tema tabana düşer", () => {
    expect(titleOverlay(true, "oled").color).toBe("#000000");
    expect(titleOverlay(true, "gece")).toEqual({
      color: "#0f1420",
      symbolColor: "#d0d7e2",
      height: 36,
    });
    expect(titleOverlay(false, "kagit").color).toBe("#f7f4ee");
    expect(titleOverlay(true, "kontrast").symbolColor).toBe("#f2f2f2");
    expect(titleOverlay(true, "koyu")).toEqual(titleOverlay(true));
    expect(titleOverlay(false, "toString")).toEqual(titleOverlay(false));
  });

  it("şerit rengi web temasının çubuk rengiyle ve paletin zeminiyle aynı", async () => {
    const { THEMES } = await import("../web/src/lib/theme");
    const css = read("apps/web/src/app/globals.css").toLowerCase();
    for (const [id, t] of Object.entries(THEMES)) {
      const o = titleOverlay(t.base === "koyu", id);
      expect(o.color).toBe(t.bar);
      expect(THEME_SOURCE[id]).toBe(t.base === "koyu" ? "dark" : "light");
      if (id === "acik" || id === "koyu") continue;
      const block = css.slice(css.indexOf(`:root[data-palet="${id}"]`));
      expect(block.slice(0, block.indexOf("}"))).toContain(`--background: ${o.color};`);
      expect(block.slice(0, block.indexOf("}"))).toContain(`--foreground-soft: ${o.symbolColor};`);
    }
  });
});

describe("windowFrame", () => {
  it("Windows'ta sistem şeridi yok, düğmeler overlay", () => {
    expect(windowFrame({ platform: "win32", dark: true })).toEqual({
      titleBarStyle: "hidden",
      titleBarOverlay: titleOverlay(true),
    });
  });

  it("macOS'ta yerel düğmeler kalır", () => {
    expect(windowFrame({ platform: "darwin", dark: false })).toEqual({
      titleBarStyle: "hidden",
    });
  });
});

describe("uçtan uca bağlantı", () => {
  it("ana pencere çerçeveyi kullanır, tema değişince düğme rengi güncellenir", () => {
    const main = read("apps/desktop/main.cjs");
    expect(main).toMatch(/\.\.\.windowFrame\(/);
    expect(main).toMatch(/setTitleBarOverlay\(titleOverlay\(/);
    expect(main).toMatch(/nativeTheme\.on\("updated"/);
  });

  it("web şeridinin yüksekliği overlay ile aynı", () => {
    const css = read("apps/web/src/app/globals.css");
    expect(css).toContain(`--baslik-h: ${TITLE_HEIGHT}px`);
  });

  it("ön yükleyici sayfaya çerçevesiz pencereyi bildirir", () => {
    expect(read("apps/desktop/preload.cjs")).toMatch(/pencere:\s*"cercevesiz"/);
  });
});
