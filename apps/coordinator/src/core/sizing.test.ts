import { describe, expect, it } from "vitest";
import {
  decideSize,
  flowFor,
  historySignal,
  sizeLine,
  titleSimilarity,
  type SizingInput,
} from "./sizing";

const base: SizingInput = {
  modelSize: "kucuk",
  request: "Kullanım belgesindeki yazım hatasını düzelt",
  title: "Yazım hatasını düzelt",
  summary: null,
  files: ["docs/kullanim.md"],
  externalEffect: false,
  uncertainty: "dusuk",
  isSelf: true,
  history: [],
};

describe("iş boyutlaması", () => {
  it("tek dosya, düşük belirsizlik → küçük", () => {
    expect(decideSize(base).size).toBe("kucuk");
  });

  it("model 'orta' dese de sinyaller küçükse küçüğe iner", () => {
    const d = decideSize({ ...base, modelSize: "orta" });
    expect(d.size).toBe("kucuk");
    expect(d.reason).toContain("model said orta");
  });

  it("model 'büyük' dediyse asla küçültülmez", () => {
    expect(decideSize({ ...base, modelSize: "buyuk" }).size).toBe("buyuk");
  });

  it("dosyalar belirsiz → en az orta", () => {
    expect(decideSize({ ...base, files: null }).size).toBe("orta");
    expect(decideSize({ ...base, files: [] }).reason).toContain("files unclear");
  });

  it("dosya sayısı: 2–6 orta, 7+ büyük", () => {
    expect(decideSize({ ...base, files: ["a.ts", "b.ts"] }).size).toBe("orta");
    const many = Array.from({ length: 7 }, (_, i) => `f${i}.ts`);
    expect(decideSize({ ...base, files: many }).size).toBe("buyuk");
  });

  it("korumalı çekirdek, dış etki ve paket kurulumu → en az orta", () => {
    expect(decideSize({ ...base, files: ["packages/db/src/schema.ts"] }).reason).toContain(
      "protected core",
    );
    expect(decideSize({ ...base, files: ["packages/db/src/schema.ts"] }).size).toBe("orta");
    expect(decideSize({ ...base, externalEffect: true }).size).toBe("orta");
    expect(decideSize({ ...base, request: "Sonucu Slack'e gönder" }).size).toBe("orta");
    expect(decideSize({ ...base, request: "npm install zod yap" }).size).toBe("orta");
  });

  it("başka projede Workspace korumalı listesi uygulanmaz, .hafiza her yerde korumalı", () => {
    expect(decideSize({ ...base, isSelf: false, files: ["scripts/x.ps1"] }).size).toBe("kucuk");
    expect(decideSize({ ...base, isSelf: false, files: [".memory/notes.md"] }).size).toBe("orta");
  });

  it("belirsizlik: bilinmiyorsa orta, yüksekse büyük (plan onayı)", () => {
    expect(decideSize({ ...base, uncertainty: null }).size).toBe("orta");
    expect(decideSize({ ...base, uncertainty: "yuksek" }).size).toBe("buyuk");
  });

  it("benzer geçmiş iş uzun sürdüyse bir basamak artar", () => {
    const history = [
      {
        title: "Yazım hatasını düzelt",
        size: "kucuk" as const,
        status: "kapandi" as const,
        minutes: 90,
        attemptCount: 1,
      },
    ];
    const d = decideSize({ ...base, history });
    expect(d.size).toBe("orta");
    expect(d.reason).toContain("took longer than");
    // Benzer iş varken model "orta" dediyse küçültme yapılmaz.
    expect(decideSize({ ...base, modelSize: "orta", history }).size).toBe("buyuk");
  });

  it("sorunlu biten benzer iş sinyal verir; benzemeyen iş vermez", () => {
    const troubled = [
      {
        title: "Yazım hatasını düzelt",
        size: null,
        status: "iptal" as const,
        minutes: null,
        attemptCount: 1,
      },
    ];
    expect(historySignal("Yazım hatasını düzelt", troubled)).toContain("trouble");
    expect(historySignal("Motor sürücü kartını tasarla", troubled)).toBeNull();
  });

  it("başlık benzerliği Türkçe büyük harfe duyarsız", () => {
    expect(titleSimilarity("İŞ BOYUTLAMASI", "iş boyutlaması")).toBe(1);
    expect(titleSimilarity("", "x")).toBe(0);
  });

  it("akış ve tek satır", () => {
    expect(flowFor("kucuk", true)).toBe("hizli");
    expect(flowFor("kucuk", false)).toBe("normal");
    expect(flowFor("buyuk", false)).toBe("planli");
    expect(sizeLine("orta", false, "2 files")).toBe("orta · normal flow — 2 files");
  });
});
