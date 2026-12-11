import { describe, expect, it } from "vitest";
import { invertKeys, readKey, withBothKeys, withNewKeys, type KeyTable } from "./legacy-keys";

const TABLE: KeyTable = {
  tur: "kind",
  metin: "text",
  sorular: { to: "questions", keys: { soru: "question", secenekler: "options" } },
  ayar: { keys: { seviye: "level" } },
};

describe("withNewKeys", () => {
  it("eski anahtarları yeni adlarına çevirir, bilinmeyenleri korur", () => {
    expect(withNewKeys({ tur: "asistan", metin: "merhaba", id: "1" }, TABLE)).toEqual({
      id: "1",
      kind: "asistan",
      text: "merhaba",
    });
  });

  it("iç içe tabloyu dizinin her öğesine uygular; ad aynı kalan alanın içi de çevrilir", () => {
    const old = { sorular: [{ soru: "Ne?", secenekler: ["a"] }], ayar: { seviye: 3 } };
    expect(withNewKeys(old, TABLE)).toEqual({
      questions: [{ question: "Ne?", options: ["a"] }],
      ayar: { level: 3 },
    });
  });

  it("aynı kayıtta iki ad varsa yeni ad kazanır", () => {
    expect(withNewKeys({ metin: "eski", text: "yeni" }, TABLE)).toEqual({ text: "yeni" });
  });

  it("yeni adlı kayıttaki iç içe eski alanları da çevirir", () => {
    expect(withNewKeys({ questions: [{ soru: "x" }] }, TABLE)).toEqual({
      questions: [{ question: "x" }],
    });
  });

  it("zaten yeni kayıtta değişiklik yapmaz; girdiyi değiştirmez", () => {
    const fresh = { kind: "k", text: "t", questions: [{ question: "q" }] };
    const copy = structuredClone(fresh);
    expect(withNewKeys(fresh, TABLE)).toEqual(copy);
    const old = { metin: "m" };
    withNewKeys(old, TABLE);
    expect(old).toEqual({ metin: "m" });
  });

  it("nesne olmayan girdiyi aynen döndürür, diziyi öğe öğe çevirir", () => {
    expect(withNewKeys(null, TABLE)).toBeNull();
    expect(withNewKeys("x", TABLE)).toBe("x");
    expect(withNewKeys([{ tur: "a" }, 3], TABLE)).toEqual([{ kind: "a" }, 3]);
  });
});

describe("readKey ve invertKeys", () => {
  it("önce yeni, sonra eski ad", () => {
    expect(readKey({ text: "y", metin: "e" }, "text", "metin")).toBe("y");
    expect(readKey({ metin: "e" }, "text", "metin")).toBe("e");
    expect(readKey({}, "text", "metin")).toBeUndefined();
    expect(readKey(null, "text")).toBeUndefined();
  });

  it("tabloyu tersine çevirir", () => {
    expect(invertKeys(TABLE)).toEqual({
      kind: "tur",
      text: "metin",
      questions: "sorular",
      ayar: "ayar",
    });
  });
});

describe("withBothKeys", () => {
  it("yeni adların yanına eski adları da yazar (iç içe)", () => {
    const out = withBothKeys(
      { kind: "a", questions: [{ question: "q" }], ayar: { level: 1 }, id: "1" },
      TABLE,
    );
    expect(out).toEqual({
      kind: "a",
      tur: "a",
      questions: [{ question: "q" }],
      sorular: [{ soru: "q" }],
      ayar: { level: 1, seviye: 1 },
      id: "1",
    });
  });

  it("çift yazılmış kayıt withNewKeys ile aynı yeni kayda döner", () => {
    const fresh = { kind: "a", text: "t", questions: [{ question: "q", options: ["x"] }] };
    expect(withNewKeys(withBothKeys(fresh, TABLE), TABLE)).toEqual(fresh);
  });
});
