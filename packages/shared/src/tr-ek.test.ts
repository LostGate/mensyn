import { describe, expect, it } from "vitest";
import { caseSuffix } from "./tr-ek";

describe("caseSuffix", () => {
  it.each([
    ["Ali", "in", "Ali'nin"],
    ["Ali", "e", "Ali'ye"],
    ["Ali", "i", "Ali'yi"],
    ["Ali", "de", "Ali'de"],
    ["Ali", "den", "Ali'den"],
    ["Deniz", "in", "Deniz'in"],
    ["Burak", "e", "Burak'a"],
    ["Burak", "de", "Burak'ta"],
    ["Burak", "den", "Burak'tan"],
    ["Oğuz", "in", "Oğuz'un"],
    ["Gül", "i", "Gül'ü"],
    ["Ayşe", "in", "Ayşe'nin"],
    ["Ufuk", "in", "Ufuk'un"],
    ["Ilgın", "e", "Ilgın'a"],
    ["Çağlar", "de", "Çağlar'da"],
  ] as const)("%s + %s → %s", (name, suffix, expected) => {
    expect(caseSuffix(name, suffix)).toBe(expected);
  });
});
