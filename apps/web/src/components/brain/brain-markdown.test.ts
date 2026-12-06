import { describe, expect, it } from "vitest";
import { parseBlocks, splitFrontmatter, yamlScalar } from "./brain-markdown";

describe("beyin markdown ayrıştırma", () => {
  it("frontmatter: tırnak ve kaçışlar açılır, gövde ayrılır", () => {
    const f = splitFrontmatter(
      '---\nname: hep-turkce\ndescription: "Ona \\"yapayım mı\\" deme"\n---\nGövde\n',
    );
    expect(f.meta).toEqual([
      ["name", "hep-turkce"],
      ["description", 'Ona "yapayım mı" deme'],
    ]);
    expect(f.body).toBe("Gövde\n");
    expect(yamlScalar("'it''s'")).toBe("it's");
  });

  it("bloklar: başlık, iç içe ve görev listesi, tablo, kod, ayraç", () => {
    const b = parseBlocks(
      "# Başlık\n\n- bir\n  - iki\n- [x] bitti\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```ts\nx\n```\n\n---\n\nson",
    );
    expect(b.map((x) => x.t)).toEqual(["h", "list", "table", "code", "hr", "p"]);
    const list = b[1] as Extract<(typeof b)[number], { t: "list" }>;
    expect(list.items.map((i) => [i.depth, i.text, !!i.done])).toEqual([
      [0, "bir", false],
      [1, "iki", false],
      [0, "bitti", true],
    ]);
    expect((b[2] as { rows: string[][] }).rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect((b[3] as { lang: string }).lang).toBe("ts");
  });
});
