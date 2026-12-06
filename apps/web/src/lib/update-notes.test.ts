import { describe, expect, it } from "vitest";
import { noteView } from "./update-notes";

describe("güncelleme notları görünümü", () => {
  it("ilk beş not, kalanı notsuz commit'lerle birlikte sayılır", () => {
    const notes = ["a", "b", "c", "d", "e", "f", "g"];
    expect(noteView(notes, 3)).toEqual({ maddeler: ["a", "b", "c", "d", "e"], kalan: 5 });
  });

  it("az notta hepsi görünür; yalnız notsuz commit varsa yalnız sayı", () => {
    expect(noteView(["a"], 0)).toEqual({ maddeler: ["a"], kalan: 0 });
    expect(noteView([], 4)).toEqual({ maddeler: [], kalan: 4 });
  });

  it("not bilgisi yoksa (eski koordinatör) liste yok", () => {
    expect(noteView(undefined, undefined)).toBeNull();
    expect(noteView([], 0)).toBeNull();
  });
});
