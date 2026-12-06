import { describe, expect, it } from "vitest";
import {
  MAX_STEPS,
  MAX_STEP_TEXT,
  stepAdvance,
  stepText,
  stepCount,
  stepsExtract,
  stepsFinish,
  stepsAdd,
  stepsSetup,
} from "./is-adimlari";

const states = (a: { status: string }[]) => a.map((x) => x.status[0]).join("");

describe("adimlariAyikla", () => {
  it("Adımlar: başlığından sonraki numaralı satırları alır", () => {
    const m = [
      "[workspace] Sohbete iş listesi.",
      "calisma ac sistem is-yapilacaklar",
      "Adımlar:",
      "1) Altyapıyı incele",
      "2. Adım verisini deftere ekle",
      "- Sohbet kartını çiz",
      "Bitti ölçütü: testler geçti.",
      "9) Bu satır listeye girmez",
    ].join("\n");
    expect(stepsExtract(m)).toEqual([
      "Altyapıyı incele",
      "Adım verisini deftere ekle",
      "Sohbet kartını çiz",
    ]);
  });

  it("Yapılacak: başlığı da geçer; ikisi varsa Adımlar kazanır", () => {
    expect(stepsExtract("Yapılacak:\n1) Bir\n2) İki")).toEqual(["Bir", "İki"]);
    expect(stepsExtract("Yapılacak:\n1) Uzun tarif\nAdımlar:\n1) Kısa\n2) Öz")).toEqual([
      "Kısa",
      "Öz",
    ]);
  });

  it("İngilizce Steps: başlığı da geçer; Steps, To-do'dan önce gelir (dil geçişi #142)", () => {
    expect(stepsExtract("[workspace] Translate rules.\nSteps:\n1. List files\n2. Translate")).toEqual([
      "List files",
      "Translate",
    ]);
    expect(stepsExtract("To-do:\n- a\n- b\n\n**Steps:**\n1. x\n2. y")).toEqual(["x", "y"]);
  });

  it("liste yoksa, başlık satır içindeyse ya da başlıksız listede boş", () => {
    expect(stepsExtract("Şunu düzelt: düğme çalışmıyor.")).toEqual([]);
    expect(stepsExtract("Adımlar: önce bak sonra yaz")).toEqual([]);
    expect(stepsExtract("1) başlıksız liste\n2) sayılmaz")).toEqual([]);
  });

  it("uzun maddeyi başlığa indirir, yineleneni atar, sayıyı sınırlar", () => {
    const [long] = stepsExtract(
      "Adımlar:\n1) Koordinatör iş verdiğinde adımlar otomatik listelensin (çalışanın ara sonuçları ilerlemeyi işaretlesin: bekliyor/sürüyor/bitti).",
    );
    expect(long).toBe("Koordinatör iş verdiğinde adımlar otomatik listelensin");
    expect(stepsExtract("Adımlar:\n1) Aynı\n2) Aynı\n3) Başka")).toEqual(["Aynı", "Başka"]);
    const many = `Adımlar:\n${Array.from({ length: 20 }, (_, i) => `${i + 1}) adım ${i + 1}`).join("\n")}`;
    expect(stepsExtract(many)).toHaveLength(MAX_STEPS);
  });

  it("boş satırla ayrılmış ve girintili devam satırlı liste", () => {
    expect(stepsExtract("Adımlar:\n1) Bir\n   ayrıntı satırı\n\n2) İki\n\nSon söz")).toEqual([
      "Bir",
      "İki",
    ]);
  });
});

describe("adimMetni", () => {
  it("duraksız uzun metni kelime sınırından kırpar", () => {
    const m = stepText("kelime ".repeat(40));
    expect(m.length).toBeLessThanOrEqual(MAX_STEP_TEXT);
    expect(m.endsWith("…")).toBe(true);
  });
  it("biçim işaretlerini atar", () => {
    expect(stepText("**Kural metni**: `beyin` altına")).toBe("Kural metni: beyin altına");
  });
});

describe("ilerleme", () => {
  const four = stepsSetup(["a", "b", "c", "d"]);

  it("yeni işte ilk adım sürer", () => {
    expect(states(four)).toBe("sbbb");
    expect(stepsSetup([])).toEqual([]);
  });

  it("numarasız ara sonuç sıradaki adıma geçer; son adımı yalnız teslim bitirir", () => {
    let a = stepAdvance(four);
    expect(a.map((x) => x.status)).toEqual(["bitti", "suruyor", "bekliyor", "bekliyor"]);
    a = stepAdvance(stepAdvance(a));
    expect(a.map((x) => x.status)).toEqual(["bitti", "bitti", "bitti", "suruyor"]);
    expect(stepAdvance(a)).toEqual(a);
    expect(stepsFinish(a).every((x) => x.status === "bitti")).toBe(true);
    expect(stepCount(a)).toEqual({ complete: 3, total: 4 });
  });

  it("numaralı ara sonuç o adıma kadar bitirir, geri almaz", () => {
    const a = stepAdvance(four, 3);
    expect(a.map((x) => x.status)).toEqual(["bitti", "bitti", "bitti", "suruyor"]);
    expect(stepAdvance(a, 1)).toEqual(a);
    expect(stepAdvance(four, 9).every((x) => x.status === "bitti")).toBe(true);
    expect(stepAdvance(four, 0)).toEqual(four);
  });

  it("girdiyi değiştirmez", () => {
    stepAdvance(four, 2);
    stepsFinish(four);
    expect(states(four)).toBe("sbbb");
  });

  it("ek adımlar sona girer; biten listede ilki sürer", () => {
    const finished = stepsFinish(stepsSetup(["a", "b"]));
    expect(stepsAdd(finished, ["b", "c", "d"]).map((x) => x.status)).toEqual([
      "bitti",
      "bitti",
      "suruyor",
      "bekliyor",
    ]);
    expect(stepsAdd(four, ["a"]).map((x) => x.text)).toEqual(["a", "b", "c", "d"]);
    expect(stepsAdd(four, ["e"])).toHaveLength(5);
  });
});
