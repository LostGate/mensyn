import { describe, expect, it } from "vitest";
import { tokenize } from "./syntax";

describe("jetonla", () => {
  it("anahtar kelime, işlev, sayı, dize ve yorumu ayırır", () => {
    expect(tokenize('def kanal(c):\n    return round(c, 2) # not\nx = "a"')).toEqual([
      { tur: "anahtar", metin: "def" },
      { tur: "metin", metin: " " },
      { tur: "islev", metin: "kanal" },
      { tur: "metin", metin: "(c):\n    " },
      { tur: "anahtar", metin: "return" },
      { tur: "metin", metin: " " },
      { tur: "islev", metin: "round" },
      { tur: "metin", metin: "(c, " },
      { tur: "sayi", metin: "2" },
      { tur: "metin", metin: ") " },
      { tur: "yorum", metin: "# not" },
      { tur: "metin", metin: "\nx = " },
      { tur: "dize", metin: '"a"' },
    ]);
  });
  it("satır içi # ve -- yorum sayılmaz; metin bozulmadan geri birleşir", () => {
    const code = "color: #fff; a--b; // son";
    const j = tokenize(code);
    expect(j.map((x) => x.metin).join("")).toBe(code);
    expect(j.filter((x) => x.tur === "yorum")).toEqual([{ tur: "yorum", metin: "// son" }]);
  });
});
