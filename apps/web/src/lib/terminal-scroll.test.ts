import { describe, expect, it } from "vitest";
import { step, flowStart, accumulate, snapTo, wheelPixel } from "./terminal-scroll";

const H = 17;
const free = { top: false, atBottom: false };

describe("piksel kaydırma", () => {
  it("küçük teker adımı yalnız kesir olarak birikir", () => {
    const r = accumulate({ hedef: 0, visible: 0 }, -5, H, free);
    expect(r.satir).toBe(0);
    expect(r.durum.hedef).toBe(5);
  });

  it("satırı geçen kısım xterm'e satır olarak gider, görünen kayma sürekli kalır", () => {
    const r = accumulate({ hedef: 10, visible: 10 }, -12, H, free);
    expect(r.satir).toBe(-1); // bir satır geçmişe
    expect(r.durum.hedef).toBe(5);
    // xterm 1 satır kaydırınca içerik h aşağı iner; görünen kesir h azalır → ekranda sıçrama yok.
    expect(r.durum.visible).toBe(10 - H);
  });

  it("geçmişin başında yukarı, en altta aşağı gitmez", () => {
    expect(accumulate({ hedef: 0, visible: 0 }, -40, H, { top: true, atBottom: false })).toEqual({
      durum: { hedef: 0, visible: 0 },
      satir: 0,
    });
    expect(accumulate({ hedef: 0, visible: 0 }, 40, H, { top: false, atBottom: true }).satir).toBe(
      0,
    );
  });

  it("durunca en yakın satıra oturur", () => {
    expect(snapTo({ hedef: 12, visible: 12 }, H).satir).toBe(-1);
    expect(snapTo({ hedef: 4, visible: 4 }, H)).toEqual({
      durum: { hedef: 0, visible: 4 },
      satir: 0,
    });
  });

  it("görünen hedefe yaklaşır ve oturur", () => {
    let d = { hedef: 0, visible: 17 };
    for (let i = 0; i < 30; i++) d = step(d);
    expect(d.visible).toBe(0);
  });

  it("teker kipleri ve akış sınırı", () => {
    expect(wheelPixel({ deltaY: 3, deltaMode: 1 }, H, 20)).toBe(51);
    expect(wheelPixel({ deltaY: 1, deltaMode: 2 }, H, 20)).toBe(340);
    expect(flowStart(5, 1, H)).toBe(22);
    expect(flowStart(0, 10, H)).toBe(51);
  });
});
