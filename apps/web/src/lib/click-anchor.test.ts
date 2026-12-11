import { describe, expect, it } from "vitest";
import { ANCHOR_MS, type ClickAnchor, keepAnchor } from "./click-anchor";

/** Akıştaki öğe: ekrandaki üst kenarı içerik konumu − kaydırma. */
function scene(
  contentUpper: number,
  k: { scrollTop: number; scrollHeight: number; clientHeight: number },
) {
  const el = {
    isConnected: true,
    getBoundingClientRect: () => ({ top: contentUpper - k.scrollTop }),
  } as unknown as Element;
  return el;
}

describe("tıklama çapası", () => {
  it("alta sabitleme tıklanan öğeyi kaydırdıysa geri alır", () => {
    // 800 px içerik, 600 px alan, altta (scrollTop 200); tıklanan öğe içerikte 500'de → ekranda 300.
    const k = { scrollTop: 200, scrollHeight: 800, clientHeight: 600 };
    const el = scene(500, k);
    const anchor: ClickAnchor = { el, upper: 300, bitis: ANCHOR_MS };
    // Öğenin altı 170 px açıldı ve eski mantık alta sabitledi.
    k.scrollHeight = 970;
    k.scrollTop = 370;
    const attached = keepAnchor(k, anchor, 100);
    expect(k.scrollTop).toBe(200);
    expect(el.getBoundingClientRect().top).toBe(300);
    // Altta 170 px kaldı: artık yapışık değil, sıradaki içerik sohbeti aşağı çekmez.
    expect(attached).toBe(false);
  });

  it("küçük açılmada sohbet yapışık kalır", () => {
    const k = { scrollTop: 200, scrollHeight: 810, clientHeight: 600 };
    const anchor: ClickAnchor = { el: scene(500, k), upper: 300, bitis: ANCHOR_MS };
    expect(keepAnchor(k, anchor, 100)).toBe(true);
    expect(k.scrollTop).toBe(200);
  });

  it("süresi dolan ya da akıştan çıkan çapa yok sayılır", () => {
    const k = { scrollTop: 370, scrollHeight: 970, clientHeight: 600 };
    const el = scene(500, k);
    expect(keepAnchor(k, { el, upper: 300, bitis: ANCHOR_MS }, ANCHOR_MS)).toBeNull();
    expect(keepAnchor(k, null, 0)).toBeNull();
    const disconnected = {
      ...el,
      isConnected: false,
      getBoundingClientRect: el.getBoundingClientRect,
    };
    expect(
      keepAnchor(k, { el: disconnected as Element, upper: 300, bitis: ANCHOR_MS }, 100),
    ).toBeNull();
    expect(k.scrollTop).toBe(370);
  });
});
