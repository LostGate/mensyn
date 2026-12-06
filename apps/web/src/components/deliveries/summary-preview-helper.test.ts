import { describe, expect, it } from "vitest";
import {
  writeSize,
  more,
  inputName,
  cardMeta,
  summaryType,
  panelMeta,
} from "./summary-preview-helper";

describe("ozet-onizleme-yardimci", () => {
  it("türü uzantıdan tanır", () => {
    expect(summaryType("Rapor.DOCX")).toBe("docx");
    expect(summaryType("a.ipynb")).toBe("ipynb");
    expect(summaryType("a.pdf")).toBeNull();
  });
  it("boyutu tr-TR yazar", () => {
    expect(writeSize(512)).toBe("512 B");
    expect(writeSize(2048)).toBe("2 KB");
    expect(writeSize(12.5 * 1024 * 1024)).toBe("12,5 MB");
  });
  it("kalan dosya sayısı", () => {
    expect(more(25, 20)).toBe("ve 5 dosya daha");
    expect(more(20, 20)).toBeNull();
  });
  it("klasöre / ekler", () => {
    expect(inputName({ ad: "src", klasor: true })).toBe("src/");
    expect(inputName({ ad: "src/", klasor: true })).toBe("src/");
    expect(inputName({ ad: "a.txt", klasor: false })).toBe("a.txt");
  });
  it("meta satırları", () => {
    expect(cardMeta({ tur: "docx", sayfa: 12, kelime: 3400, paragraflar: [] })).toBe(
      "12 sayfa · 3.400 kelime",
    );
    expect(cardMeta({ tur: "docx", paragraflar: [] })).toBe("");
    expect(cardMeta({ tur: "pptx", slayt: 8, basliklar: [] })).toBe("8 slayt");
    expect(
      cardMeta({ tur: "zip", girdiSayisi: 3, toplamBoyut: 12 * 1024 * 1024, girdiler: [] }),
    ).toBe("3 dosya · 12 MB");
    expect(
      cardMeta({ tur: "ipynb", hucre: 14, kod: 9, markdown: 5, dil: "python", ilkHucreler: [] }),
    ).toBe("Python · 14 hücre");
    expect(panelMeta({ tur: "pptx", slayt: 8, basliklar: [] }, 2048)).toBe(
      "Sunum · 8 slayt · 2 KB",
    );
  });
});
