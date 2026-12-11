import { describe, expect, it } from "vitest";
import { STATUS, CALM, transition, bodyColored, faceIdle, faceStatus } from "./face-state";

describe("ajan yüzü durumu", () => {
  it("rozetten yüz hâli", () => {
    expect(faceStatus("bosta", false)).toBe("bosta");
    expect(faceStatus("okuyor", false)).toBe("okuyor");
    expect(faceStatus("yardimci", false)).toBe("yardimci");
    expect(faceStatus("yenileniyor", false)).toBe("yenileniyor");
    expect(faceStatus("kapali", true)).toBe("hata");
    expect(faceStatus("kapali", false)).toBe("uyku");
  });

  it("işten boşa geçişte önce bitti; onay, hata ve yenilemeden değil", () => {
    for (const is of ["dusunuyor", "okuyor", "test", "render", "mesaj", "yardimci"] as const)
      expect(transition(is, "bosta")).toBe("bitti");
    expect(transition("onay", "bosta")).toBe("bosta");
    expect(transition("cevap", "bosta")).toBe("bosta");
    expect(transition("hata", "bosta")).toBe("bosta");
    expect(transition("yenileniyor", "bosta")).toBe("bosta");
    expect(transition("bosta", "komut")).toBe("komut");
  });

  it("masaüstünde sesli mod açıkken yüzler sürer; yalnız telefon perdesi ve büyüyen kart bekletir", () => {
    const face = { voiceOpen: false, mobile: false, growing: null, id: "calisan1" };
    expect(faceIdle(face)).toBe(false);
    expect(faceIdle({ ...face, voiceOpen: true })).toBe(false);
    expect(faceIdle({ ...face, voiceOpen: true, mobile: true })).toBe(true);
    expect(faceIdle({ ...face, mobile: true })).toBe(false);
    expect(faceIdle({ ...face, growing: "calisan2" })).toBe(true);
    expect(faceIdle({ ...face, growing: "calisan1" })).toBe(false);
  });

  it("onaylı 15 durum + cevap + bekliyor + bitti + uyku, her birinin ailesi ve etiketi var", () => {
    expect(Object.keys(STATUS)).toHaveLength(19);
    // Bekliyor: yardımcı beklemesiyle aynı palet ailesi (yeni renk yok), üst ışık gezmez.
    expect(STATUS.waiting).toEqual({ aile: "bekleme", etiket: "Bekliyor" });
    expect(CALM.has("waiting")).toBe(true);
    expect(STATUS.render).toEqual({ aile: "gorsel", etiket: "Render alıyor" });
    expect(STATUS.yenileniyor.aile).toBe("sistem");
  });
});

describe("gövde rengi", () => {
  it("renkli ailelerde gövde durum rengine döner, nötr ve turuncu hâllerde kendi renginde kalır", () => {
    for (const d of [
      "dusunuyor",
      "okuyor",
      "web",
      "render",
      "gorsel",
      "yardimci",
      "onay",
      "cevap",
      "hata",
    ] as const)
      expect(bodyColored(d), d).toBe(true);
    for (const d of ["bosta", "bitti", "uyku", "duzenliyor", "komut", "test"] as const)
      expect(bodyColored(d), d).toBe(false);
  });
});
