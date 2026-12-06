import { describe, expect, it } from "vitest";
import { visibleInterval, itemLine, setupLines, columnCount, stickyHeader } from "./virtual-list";

const O = { sutun: 3, oge: 100, baslik: 28, rowGap: 4, groupInterval: 20 };
const files = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("sanal liste", () => {
  it("sütun sayısı auto-fill minmax(184px) ile aynı", () => {
    expect(columnCount(183)).toBe(1);
    expect(columnCount(372)).toBe(2); // 2×184 + 4
    expect(columnCount(1022)).toBe(5);
    expect(columnCount(1576)).toBe(8);
  });

  it("grupları başlık + satırlara açar, sıra ve konumlar doğru", () => {
    const { satirlar: lines, toplam: total } = setupLines(
      [
        { grup: "bugun", files: files(4) },
        { grup: "dun", files: files(2) },
      ],
      O,
    );
    expect(lines.map((s) => s.tur)).toEqual(["baslik", "ogeler", "ogeler", "baslik", "ogeler"]);
    const [, a, b, , c] = lines;
    expect(a).toMatchObject({ upper: 28, height: 104, firstIndex: 0, first: true, son: false });
    expect(b).toMatchObject({ upper: 132, height: 120, firstIndex: 3, son: true });
    expect(c).toMatchObject({ upper: 280, firstIndex: 4, first: true, son: true });
    expect(total).toBe(28 + 104 + 120 + 28 + 120);
  });

  it("yalnız görünür aralığı (tamponla) verir", () => {
    const { satirlar: lines } = setupLines([{ grup: null, files: files(300) }], O);
    expect(lines.length).toBe(100);
    const [start, last] = visibleInterval(lines, 5000, 700, 300);
    expect(start).toBe(Math.floor(4700 / 104));
    expect(last).toBe(Math.floor(6000 / 104));
    expect(visibleInterval([], 0, 700)).toEqual([0, -1]);
  });

  it("dosya sırasından satırı bulur", () => {
    const { satirlar: lines } = setupLines([{ grup: "a", files: files(7) }], O);
    expect(itemLine(lines, 6)).toMatchObject({ firstIndex: 6 });
    expect(itemLine(lines, 7)).toBeNull();
  });

  it("yapışkan başlık: geçilen grubu tutar, sonraki başlık gelince yukarı itilir", () => {
    const { satirlar: lines } = setupLines(
      [
        { grup: "bugun", files: files(3) },
        { grup: "dun", files: files(3) },
      ],
      O,
    );
    // ikinci başlık ust = 28 + 120 = 148
    expect(stickyHeader(lines, 0)).toBeNull();
    expect(stickyHeader(lines, 50)).toEqual({ grup: "bugun", sayi: 3, drift: 0 });
    expect(stickyHeader(lines, 130)).toEqual({ grup: "bugun", sayi: 3, drift: -10 });
    expect(stickyHeader(lines, 160)).toEqual({ grup: "dun", sayi: 3, drift: 0 });
  });
});
