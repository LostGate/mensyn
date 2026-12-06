import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import { watchVisibility } from "./window-visible.cjs";

function fakeWindow() {
  const win = Object.assign(new EventEmitter(), {
    visible: true,
    small: false,
    isDestroyed: () => false,
    isVisible: () => win.visible,
    isMinimized: () => win.small,
    sent: [] as unknown[],
    webContents: Object.assign(new EventEmitter(), {
      send: (channel: string, v: unknown) => {
        expect(channel).toBe("pencere-gorunur");
        win.sent.push(v);
      },
    }),
  });
  return win;
}

describe("pencere görünürlüğü (sistem göstergesi akışı)", () => {
  it("küçültme/gizleme false, geri gelme true gönderir; değişmeyeni tekrarlamaz", () => {
    const win = fakeWindow();
    watchVisibility(win);
    win.emit("show");
    win.small = true;
    win.emit("minimize");
    win.emit("minimize");
    win.small = false;
    win.emit("restore");
    win.visible = false;
    win.emit("hide");
    expect(win.sent).toEqual([true, false, true, false]);
  });
  it("sayfa yüklenince mevcut durumu bildirir", () => {
    const win = fakeWindow();
    watchVisibility(win);
    win.small = true;
    win.webContents.emit("did-finish-load");
    win.webContents.emit("did-finish-load");
    expect(win.sent).toEqual([false, false]);
  });
  it("uçtan uca bağlı: ana süreç kurar, preload aynı kanalı sayfaya açar, gösterge dinler", () => {
    const main = readFileSync(join(__dirname, "main.cjs"), "utf8");
    const preload = readFileSync(join(__dirname, "preload.cjs"), "utf8");
    const indicator = readFileSync(
      join(__dirname, "..", "web", "src", "lib", "window-visible.ts"),
      "utf8",
    );
    expect(main).toMatch(/watchVisibility\(win\)/);
    expect(preload).toMatch(/onPencereGorunur[\s\S]*"pencere-gorunur"/);
    expect(indicator).toMatch(/onPencereGorunur/);
  });
});
