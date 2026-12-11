import { describe, expect, it, vi } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import { voiceShortcutControl, setupVoiceShortcut } from "./voice-shortcut.cjs";

type Back = () => void;

function fakeShortcut({ held = [] as string[], shouldThrow = [] as string[] } = {}) {
  const record = new Map<string, Back>();
  return {
    record,
    register: vi.fn((accelerator: string, fn: Back) => {
      if (shouldThrow.includes(accelerator)) throw new Error("geçersiz");
      if (held.includes(accelerator)) return false;
      record.set(accelerator, fn);
      return true;
    }),
    unregister: vi.fn((accelerator: string) => void record.delete(accelerator)),
  };
}

function fakeWindow() {
  const outgoing: string[] = [];
  let none = false;
  return {
    outgoing,
    destroy: () => void (none = true),
    window: {
      isDestroyed: () => none,
      webContents: { isDestroyed: () => none, send: (k: string) => void outgoing.push(k) },
    },
  };
}

const silentLog = () => ({ warn: vi.fn() });

describe("sesli mod sistem kısayolu", () => {
  it("PageUp açmayı, PageDown kapatmayı ayrı kanallarla gönderir", () => {
    const gs = fakeShortcut();
    const p = fakeWindow();
    setupVoiceShortcut({ globalShortcut: gs, window: () => p.window, log: silentLog() });
    expect([...gs.record.keys()]).toEqual(["PageUp", "PageDown"]);
    gs.record.get("PageUp")!();
    gs.record.get("PageUp")!();
    gs.record.get("PageDown")!();
    // aç/kapa değil: her basış hep aynı isteği yollar, durum kararı sayfada
    expect(p.outgoing).toEqual(["ses-ac", "ses-ac", "ses-kapat"]);
  });

  it("pencere yoksa ya da kapandıysa hiçbir şey göndermez, çökmez", () => {
    const gs = fakeShortcut();
    const p = fakeWindow();
    let w: typeof p.window | null = null;
    setupVoiceShortcut({ globalShortcut: gs, window: () => w, log: silentLog() });
    expect(() => gs.record.get("PageUp")!()).not.toThrow();
    w = p.window;
    p.destroy();
    gs.record.get("PageDown")!();
    expect(p.outgoing).toEqual([]);
  });

  it("tuş başka uygulamadaysa ya da kayıt hata verirse loglar, diğerini yine kaydeder", () => {
    const gs = fakeShortcut({ held: ["PageUp"], shouldThrow: ["PageDown"] });
    const log = silentLog();
    expect(() => setupVoiceShortcut({ globalShortcut: gs, window: () => null, log })).not.toThrow();
    expect(log.warn).toHaveBeenCalledTimes(2);
    expect(log.warn.mock.calls[0][0]).toContain("PageUp");
    expect(log.warn.mock.calls[1][0]).toContain("PageDown");

    const gs2 = fakeShortcut({ held: ["PageUp"] });
    setupVoiceShortcut({ globalShortcut: gs2, window: () => null, log: silentLog() });
    expect([...gs2.record.keys()]).toEqual(["PageDown"]);
  });

  it("bırakma yalnız kaydedilen tuşları bırakır, ikinci çağrı bir şey yapmaz", () => {
    const gs = fakeShortcut({ held: ["PageUp"] });
    const release = setupVoiceShortcut({
      globalShortcut: gs,
      window: () => null,
      log: silentLog(),
    });
    release();
    release();
    expect(gs.unregister.mock.calls.map((c) => c[0])).toEqual(["PageDown"]);
  });

  it("denetim: sayfa açık demeden kaydetmez; aç/kapat tekrarına dayanıklı", () => {
    const gs = fakeShortcut();
    const d = voiceShortcutControl({ globalShortcut: gs, window: () => null, log: silentLog() });
    expect(gs.register).not.toHaveBeenCalled();
    d.set(true);
    d.set(true);
    expect([...gs.record.keys()]).toEqual(["PageUp", "PageDown"]);
    expect(gs.register).toHaveBeenCalledTimes(2);
    d.set(false);
    expect([...gs.record.keys()]).toEqual([]);
    d.set(false);
    d.release();
    expect(gs.unregister).toHaveBeenCalledTimes(2);
  });
});
