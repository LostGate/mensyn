// "Arkada ne var" penceresi: haptan büyüme değişkenleri ve canlı çıktı birikimi (2026-12-03).
import { describe, expect, it } from "vitest";
import { LineAccumulation } from "./output-stream";
import { pillOrigin } from "./background-window";

describe("haptan büyüme", () => {
  it("pencere ortada; hapın merkezine kayma ve hapın boyuna küçülme", () => {
    const k = pillOrigin({ left: 8, top: 40, width: 252, height: 36 }, 1366, 768) as Record<
      string,
      string
    >;
    expect(k["--hap-x"]).toBe(`${Math.round(8 + 126 - 683)}px`);
    expect(k["--hap-y"]).toBe(`${Math.round(40 + 18 - 384)}px`);
    expect(Number(k["--hap-sx"])).toBeCloseTo(252 / 1200, 3);
    expect(Number(k["--hap-sy"])).toBeCloseTo(36 / 720, 3);
  });
  it("hap yoksa değişken yok (CSS varsayılanı)", () => {
    expect(pillOrigin(null, 1920, 1080)).toEqual({});
  });
});

describe("çıktı birikimi", () => {
  it("parça parça gelen metni satırlara böler, yarım satırı taşır", () => {
    const b = new LineAccumulation();
    expect(b.add("bir\nik")).toBe(1);
    expect(b.son?.pieces.map((p) => p.metin).join("")).toBe("ik");
    expect(b.add("i\nüç\n")).toBe(2);
    expect(b.satirlar.map((s) => [s.no, s.pieces.map((p) => p.metin).join("")])).toEqual([
      [1, "bir"],
      [2, "iki"],
      [3, "üç"],
    ]);
    expect(b.son).toBeNull();
  });
  it("ANSI rengi satırlar arasında taşınır; hata ve uyarı satırı işaretlenir", () => {
    const b = new LineAccumulation();
    b.add("\x1b[31mFAIL src/a.test.ts\ndevam\x1b[0m\nwarning: eski\nok\n");
    expect(b.satirlar[0]).toMatchObject({ tur: "hata" });
    expect(b.satirlar[0]!.pieces[0]!.renk).toBe("kirmizi");
    expect(b.satirlar[1]!.pieces[0]!.renk).toBe("kirmizi");
    expect(b.satirlar[2]!.tur).toBe("uyari");
    expect(b.satirlar[3]!.tur).toBeUndefined();
  });
  it("sınırı aşınca eski satırlar düşer, numaralar sürer", () => {
    const b = new LineAccumulation(3);
    b.add("1\n2\n3\n4\n5\n");
    expect(b.dropped).toBe(2);
    expect(b.satirlar.map((s) => s.no)).toEqual([3, 4, 5]);
  });
});
