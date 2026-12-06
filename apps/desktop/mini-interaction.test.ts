// Mini görselleştiricinin × ve tıklaması: Windows'ta odaklanamayan pencerede basış yutulur (yalnız
// pointerup gelir); × yine de konuşma modunu kapatmalı. Elektron'la uçtan uca denemesi:
// gerçek pencereye WM_MOUSEACTIVATE sorulunca 4 (MA_NOACTIVATEANDEAT) döner.
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const { setupInteraction } = createRequire(import.meta.url)("./mini-interaction.js") as {
  setupInteraction: (box: EventTarget, mini: Record<string, () => void>) => void;
};

function setup() {
  const box = Object.assign(new EventTarget(), {
    setPointerCapture: vi.fn(),
    classList: { add: vi.fn(), remove: vi.fn() },
  });
  const mini = {
    odakla: vi.fn(),
    kapat: vi.fn(),
    surukleBasla: vi.fn(),
    surukle: vi.fn(),
    surukleBitir: vi.fn(),
  };
  setupInteraction(box, mini);
  const target = (button: boolean) => ({
    closest: (s: string) => (button && s === "button" ? {} : null),
  });
  const event = (tur: string, o: { button?: boolean; x?: number; y?: number } = {}) => {
    const e = Object.assign(new Event(tur), {
      button: 0,
      pointerId: 1,
      clientX: o.x ?? 50,
      clientY: o.y ?? 50,
    });
    Object.defineProperty(e, "target", { value: target(o.button ?? false) });
    box.dispatchEvent(e);
  };
  return { mini, event };
}

describe("mini × ve tıklama", () => {
  it("basış yutulsa da × konuşma modunu kapatır", () => {
    const { mini, event } = setup();
    event("pointerup", { button: true });
    expect(mini.kapat).toHaveBeenCalledTimes(1);
    expect(mini.odakla).not.toHaveBeenCalled();
  });

  it("basış gelen ortamda × bir kez kapatır, sürükleme başlamaz", () => {
    const { mini, event } = setup();
    event("pointerdown", { button: true });
    event("pointerup", { button: true });
    expect(mini.kapat).toHaveBeenCalledTimes(1);
    expect(mini.surukleBasla).not.toHaveBeenCalled();
  });

  it("basış yutulsa da karta tıklama Workspace'i öne getirir", () => {
    const { mini, event } = setup();
    event("pointerup");
    expect(mini.odakla).toHaveBeenCalledTimes(1);
    expect(mini.kapat).not.toHaveBeenCalled();
  });

  it("kartta kıpırdamayan basış tıklamadır", () => {
    const { mini, event } = setup();
    event("pointerdown");
    event("pointermove", { x: 52, y: 51 });
    event("pointerup", { x: 52, y: 51 });
    expect(mini.odakla).toHaveBeenCalledTimes(1);
    expect(mini.surukle).not.toHaveBeenCalled();
    expect(mini.surukleBitir).toHaveBeenCalledTimes(1);
  });

  it("sürükleme bırakılınca tıklama sayılmaz", () => {
    const { mini, event } = setup();
    event("pointerdown");
    event("pointermove", { x: 80, y: 50 });
    event("pointerup", { x: 80, y: 50 });
    expect(mini.surukle).toHaveBeenCalled();
    expect(mini.surukleBitir).toHaveBeenCalledTimes(1);
    expect(mini.odakla).not.toHaveBeenCalled();
    expect(mini.kapat).not.toHaveBeenCalled();
  });
});
