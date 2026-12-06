import { describe, expect, it } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import { setupNotifications, notificationData } from "./notification.cjs";

/** Electron Notification taklidi: kurulum seçeneklerini kaydeder, olayları elle tetikletir. */
function fakeNotification() {
  const created: { o: Record<string, unknown>; events: Record<string, () => void> }[] = [];
  class N {
    events: Record<string, () => void> = {};
    constructor(o: Record<string, unknown>) {
      created.push({ o, events: this.events });
    }
    static isSupported() {
      return true;
    }
    on(name: string, f: () => void) {
      this.events[name] = f;
    }
    show() {}
  }
  return { N, created };
}

describe("masaüstü bildirimi", () => {
  it("başıboş kısayol gösterimden önce temizlenir; başlık Mensyn, sessiz", () => {
    const { N, created } = fakeNotification();
    const order: string[] = [];
    const notify = setupNotifications({
      Notification: N,
      window: () => null,
      clearShortcut: () => order.push("temizlik"),
    });
    notify({ baslik: "Luna izin istiyor: npm install", proje: "workspace" });
    expect(order).toEqual(["temizlik"]);
    expect(created[0]!.o).toMatchObject({
      title: "Mensyn",
      body: "Luna izin istiyor: npm install",
      silent: true,
    });
  });

  it("temizlik hatası bildirimi engellemez", () => {
    const { N } = fakeNotification();
    const notify = setupNotifications({
      Notification: N,
      window: () => null,
      clearShortcut: () => {
        throw new Error("kilitli");
      },
    });
    expect(notify({ baslik: "Pixel soruyor: Renk?", proje: null })).not.toBeNull();
  });

  it("veri doğrulaması", () => {
    expect(notificationData({ baslik: "  " })).toBeNull();
    expect(notificationData({ baslik: "a".repeat(200), proje: "X Y" })).toEqual({
      baslik: "a".repeat(120),
      proje: null,
    });
  });
});
