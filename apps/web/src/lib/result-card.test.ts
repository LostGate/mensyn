import { createRequire } from "node:module";
import { resultFileType } from "@workspace/shared";
import { describe, expect, it, vi } from "vitest";
import { notificationRequired } from "../components/result-notification";
import { sizeText, resultFileUrl } from "../components/coordinator/result-card";
import { resolveInterval } from "./interval";

// Electron bildirim modülü (CommonJS) Node'da sahte Notification ile denenir.
const { setupNotifications: setupNotification, notificationData } = createRequire(import.meta.url)(
  "../../../desktop/notification.cjs",
) as {
  setupNotifications: (o: unknown) => (d: unknown) => unknown;
  notificationData: (d: unknown) => unknown;
};

describe("sonuç kartı", () => {
  it("dosya türü uzantıdan", () => {
    expect(resultFileType("a.PNG")).toBe("gorsel");
    expect(resultFileType("film.mp4")).toBe("video");
    expect(resultFileType("rapor.pdf")).toBe("pdf");
    expect(resultFileType("bom.xlsx")).toBe("belge");
    expect(resultFileType("kol.step")).toBe("diger");
  });

  it("dosya adresi kodlanır; boyut okunur", () => {
    expect(resultFileUrl("C:\\W\\a b.png", true)).toBe(
      "/api/result/file?path=C%3A%5CW%5Ca%20b.png&download=1",
    );
    expect(sizeText(900)).toBe("900 B");
    expect(sizeText(2048)).toBe("2 KB");
    expect(sizeText(3.5 * 1024 * 1024)).toBe("3,5 MB");
  });

  it("Range: tek aralık, son ek ve geçersizler", () => {
    expect(resolveInterval("bytes=0-99", 1000)).toEqual([0, 99]);
    expect(resolveInterval("bytes=900-", 1000)).toEqual([900, 999]);
    expect(resolveInterval("bytes=-100", 1000)).toEqual([900, 999]);
    expect(resolveInterval("bytes=0-5000", 1000)).toEqual([0, 999]);
    expect(resolveInterval("bytes=1000-", 1000)).toBeNull();
    expect(resolveInterval("bytes=5-1", 1000)).toBeNull();
    expect(resolveInterval("items=0-1", 1000)).toBeNull();
  });
});

describe("masaüstü bildirimi", () => {
  it("kart ekranda görünüyorsa bildirim yok, değilse var", () => {
    const t = { odak: true, yol: "/", acikProje: "robot-projesi", sonucProjesi: "robot-projesi" };
    expect(notificationRequired(t)).toBe(false);
    expect(notificationRequired({ ...t, odak: false })).toBe(true);
    expect(notificationRequired({ ...t, yol: "/onaylar" })).toBe(true);
    expect(notificationRequired({ ...t, acikProje: null })).toBe(true);
  });

  it("veri doğrulanır: başlık kırpılır, geçersiz proje Genel olur", () => {
    expect(notificationData({ baslik: "  İş  ", proje: "robot-projesi" })).toEqual({
      baslik: "İş",
      proje: "robot-projesi",
    });
    expect(notificationData({ baslik: "x", proje: "../a" })).toEqual({ baslik: "x", proje: null });
    expect(notificationData({ baslik: " " })).toBeNull();
  });

  it("sade ve sessiz bildirim; tıklanınca pencere öne gelir ve sohbet açılır", () => {
    const events: Record<string, () => void> = {};
    const show = vi.fn();
    class FakeNotification {
      static isSupported = () => true;
      constructor(public option: Record<string, unknown>) {}
      on(name: string, f: () => void) {
        events[name] = f;
      }
      show = show;
    }
    const win = {
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() },
    };
    const n = setupNotification({ Notification: FakeNotification, window: () => win })({
      baslik: "Render hazır",
      proje: "robot-projesi",
    }) as FakeNotification;
    expect(n.option).toMatchObject({ title: "Mensyn", body: "Render hazır", silent: true });
    expect(show).toHaveBeenCalled();
    events.click!();
    expect(win.restore).toHaveBeenCalled();
    expect(win.focus).toHaveBeenCalled();
    expect(win.webContents.send).toHaveBeenCalledWith("bildirim-ac", "robot-projesi");
  });
});
