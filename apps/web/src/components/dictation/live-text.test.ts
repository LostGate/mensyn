import { describe, expect, it } from "vitest";
import { LiveDictation } from "./live-text";

describe("LiveDictation", () => {
  it("ara sonuçlar aynı bölgeyi değiştirir, kesin metin yerleşir", () => {
    const c = new LiveDictation("", 0);
    let r = c.yaz("", "Yarın");
    expect(r).toEqual({ metin: "Yarın", cursor: 5 });
    r = c.yaz(r.metin, "Yarın sabah robot", r.cursor);
    expect(r.metin).toBe("Yarın sabah robot");
    r = c.yaz(r.metin, "Yarın sabah robot kolunun montajını bitireceğim.", r.cursor);
    expect(r.metin).toBe("Yarın sabah robot kolunun montajını bitireceğim.");
    expect(r.cursor).toBe(r.metin.length);
  });

  it("imlecin yerine yazar, öncesi ve sonrası korunur; ara sonuç kısalınca da doğru kalır", () => {
    const m = "Not: toplantı var";
    const c = new LiveDictation(m, 5);
    let r = c.yaz(m, "Yarın öğleden", 5);
    expect(r.metin).toBe("Not: Yarın öğleden toplantı var");
    r = c.yaz(r.metin, "Yarın öğlen", r.cursor);
    expect(r.metin).toBe("Not: Yarın öğlen toplantı var");
    expect(r.metin.slice(0, r.cursor)).toBe("Not: Yarın öğlen");
  });

  it("cümle ortasında küçük harfle başlar", () => {
    const m = "Yarın toplantı var";
    const c = new LiveDictation(m, 5);
    const r = c.yaz(m, "Sabah erken", 5);
    expect(r.metin).toBe("Yarın sabah erken toplantı var");
  });

  it("seçim varsa ilk sonuç onun yerine geçer", () => {
    const m = "Bugün eski metin bitti";
    const c = new LiveDictation(m, 6, 16);
    const r = c.yaz(m, "yeni söz", 16);
    expect(r.metin).toBe("Bugün yeni söz bitti");
  });

  it("kayıt sırasında bölgenin önüne yazılan metin korunur, bölge kayar", () => {
    const c = new LiveDictation("", 0);
    let r = c.yaz("", "Merhaba");
    // Kullanıcı başa "Not: " yazdı; imleç onun sonunda.
    const manual = "Not: " + r.metin;
    r = c.yaz(manual, "Merhaba dünya", 5);
    expect(r.metin).toBe("Not: Merhaba dünya");
    // Kullanıcının imleci bölgenin önündeydi, yerinde kalır.
    expect(r.cursor).toBe(5);
  });

  it("bölgenin sonrasına yazılan metin korunur, imleç onunla kayar", () => {
    const c = new LiveDictation("", 0);
    let r = c.yaz("", "Merhaba");
    const manual = r.metin + " ve";
    r = c.yaz(manual, "Merhaba dünya", manual.length);
    expect(r.metin).toBe("Merhaba dünya ve");
    expect(r.cursor).toBe(r.metin.length);
  });

  it("kullanıcı bölgenin içine yazarsa onun metni bozulmaz, dikte imleçten sürer", () => {
    const c = new LiveDictation("", 0);
    let r = c.yaz("", "Bir iki");
    const manual = "Bir X iki";
    r = c.yaz(manual, "Bir iki üç", manual.length);
    expect(r.metin).toBe("Bir X iki üç");
  });

  it("boş ara sonuç kutuya dokunmaz", () => {
    const c = new LiveDictation("Selam", 5);
    expect(c.yaz("Selam", "", 5)).toEqual({ metin: "Selam", cursor: 5 });
  });
});
