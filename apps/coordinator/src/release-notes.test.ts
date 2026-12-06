import { describe, expect, it } from "vitest";
import { separateBodies, versionNotes } from "./release-notes";

describe("sürüm notları", () => {
  it("Surum-notu satırlarını toplar, notsuz commit'leri sayar, tekrarı atar", () => {
    const bodies = [
      "Keep faces animating\n\nBody text.\n\nSurum-notu: Yüz kartları sesli modda donmuyor\nCo-Authored-By: X",
      "Fix flaky test",
      "Add voice notice\n\nsurum-notu:   Sesli modda çalışan sonucu okunuyor  \nSurum-notu: Yüz kartları sesli modda donmuyor",
      "Two notes\n\nSurum-notu: Birinci\nSurum-notu: İkinci",
    ];
    expect(versionNotes(bodies)).toEqual({
      notlar: [
        "Yüz kartları sesli modda donmuyor",
        "Sesli modda çalışan sonucu okunuyor",
        "Birinci",
        "İkinci",
      ],
      notsuz: 1,
    });
  });

  it("boş not satırı not sayılmaz", () => {
    expect(versionNotes(["Subject\n\nSurum-notu:   "])).toEqual({ notlar: [], notsuz: 1 });
  });

  it("git log çıktısını gövdelere böler", () => {
    expect(separateBodies("A\n\nSurum-notu: x\n\x1e\nB\n\x1e\n")).toEqual([
      "A\n\nSurum-notu: x",
      "B",
    ]);
    expect(separateBodies("")).toEqual([]);
  });
});
