import { describe, expect, it } from "vitest";
import { PRESS_HOLD_MS, PressHoldDecision, isDictationShortcut } from "./shortcut";
import { addDictationText } from "./insert-text";

describe("addDictationText", () => {
  it("boş kutuya metni olduğu gibi yazar, imleç sonda", () => {
    expect(addDictationText("", 0, 0, " Merhaba dünya. ")).toEqual({
      metin: "Merhaba dünya.",
      cursor: 14,
    });
  });

  it("imlecin yerine ekler, kenarlara boşluk koyar, cümle ortasında küçük harfle başlar", () => {
    const m = "Yarın toplantı var";
    const r = addDictationText(m, 5, 5, "Sabah");
    expect(r.metin).toBe("Yarın sabah toplantı var");
    expect(r.metin.slice(0, r.cursor)).toBe("Yarın sabah");
  });

  it("cümle sonundan sonra büyük harf ve kısaltma korunur, seçimin yerine geçer", () => {
    expect(addDictationText("Tamam.", 6, 6, "Devam et").metin).toBe("Tamam. Devam et");
    expect(addDictationText("bak", 3, 3, "API çalışıyor").metin).toBe("bak API çalışıyor");
    expect(addDictationText("bir iki üç", 4, 7, "Dört").metin).toBe("bir dört üç");
    expect(addDictationText("Selam", 0, 0, "Merhaba,").metin).toBe("Merhaba, Selam");
    expect(addDictationText("ne dersin", 9, 9, "İyi").metin).toBe("ne dersin iyi");
  });

  it("noktalamadan önce boşluk koymaz; boş metin kutuyu değiştirmez", () => {
    expect(addDictationText("bitti.", 5, 5, "Galiba").metin).toBe("bitti galiba.");
    expect(addDictationText("abc", 1, 1, "   ")).toEqual({ metin: "abc", cursor: 1 });
  });
});

describe("dikte kısayolu", () => {
  const key = (o: Partial<KeyboardEvent>) =>
    ({
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      code: "Space",
      ...o,
    }) as KeyboardEvent;

  it("yalnız Ctrl+Shift+Boşluk", () => {
    expect(isDictationShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isDictationShortcut(key({}))).toBe(false);
    expect(isDictationShortcut(key({ ctrlKey: true }))).toBe(false);
    expect(isDictationShortcut(key({ ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false);
  });

  it("basılı tutup bırakınca biter; kısa basış kaydı açık bırakır, ikinci basış bitirir", () => {
    const k = new PressHoldDecision();
    expect(k.bas(0, false)).toBe("basla");
    expect(k.tutuluyor).toBe(true);
    expect(k.release(PRESS_HOLD_MS + 10)).toBe("bitir");

    expect(k.bas(1000, false)).toBe("basla");
    expect(k.release(1100)).toBeNull();
    expect(k.bas(3000, true)).toBe("bitir");
    expect(k.release(3500)).toBeNull();
  });
});
