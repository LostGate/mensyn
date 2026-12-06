import { describe, expect, it } from "vitest";
import { diffLines } from "./diff";

describe("farkSatirlari", () => {
  it("ortak satırları bağlam yapar, değişen kısmı vurgular", () => {
    expect(diffLines("a\nkedi uyur\nc", "a\nkedi koşar\nc")).toEqual([
      { tur: "ayni", metin: "a" },
      { tur: "sil", metin: "kedi uyur", emphasis: [5, 8] },
      { tur: "ekle", metin: "kedi koşar", emphasis: [5, 9] },
      { tur: "ayni", metin: "c" },
    ]);
  });
  it("sayılar eşit değilse vurgu yok; bağlam en çok 3 satır", () => {
    const old = "1\n2\n3\n4\nx\n5";
    const newValue = "1\n2\n3\n4\ny\nz\n5";
    expect(diffLines(old, newValue)).toEqual([
      { tur: "ayni", metin: "2" },
      { tur: "ayni", metin: "3" },
      { tur: "ayni", metin: "4" },
      { tur: "sil", metin: "x" },
      { tur: "ekle", metin: "y" },
      { tur: "ekle", metin: "z" },
      { tur: "ayni", metin: "5" },
    ]);
  });
  it("aradaki değişmeyen satırı ortak tutar (LCS)", () => {
    const old = "## K\n- bekliyor\n- STEP";
    const newValue = "## K\n- temiz\n- STEP\n- BOM";
    expect(diffLines(old, newValue).map((s) => [s.tur, s.metin])).toEqual([
      ["ayni", "## K"],
      ["sil", "- bekliyor"],
      ["ekle", "- temiz"],
      ["ayni", "- STEP"],
      ["ekle", "- BOM"],
    ]);
  });

  it("yeni dosyada hepsi eklenen", () => {
    expect(diffLines("", "a\nb")).toEqual([
      { tur: "ekle", metin: "a" },
      { tur: "ekle", metin: "b" },
    ]);
  });
});
