import { describe, expect, it } from "vitest";
import { columnWidths, hideHalfFence, hideHalfLine } from "./stream-table";

const TABLE = "Giriş\n\n| Ölçü | Değer |\n|---|---|\n| Süre | 220 ms |\n";

describe("akan tablo", () => {
  it("kapanmamış son tablo satırını gizler", () => {
    expect(hideHalfLine(TABLE + "| Eğ")).toBe(TABLE);
    expect(hideHalfLine("Giriş\n\n| Ölç")).toBe("Giriş\n\n");
    expect(hideHalfLine(TABLE + "|---")).toBe(TABLE);
  });
  it("satır sonu gelmemiş başlık satırını gizler (sütun sayısı henüz belli değil)", () => {
    expect(hideHalfLine("Giriş\n\n| # | Seçenek |")).toBe("Giriş\n\n");
  });
  it("başlıktan az hücreli kapanmış satırı gizler, tam satırı gösterir", () => {
    expect(hideHalfLine(TABLE + "| Eğri |")).toBe(TABLE);
    expect(hideHalfLine(TABLE + "| Eğri | ease-out |")).toBe(TABLE + "| Eğri | ease-out |");
  });
  it("hiza satırı gelene dek tek başına başlığı bekletir", () => {
    expect(hideHalfLine("Giriş\n\n| Ölçü | Değer |\n")).toBe("Giriş\n\n");
    expect(hideHalfLine("Giriş\n\n| Ölçü | Değer |\n|---")).toBe("Giriş\n\n");
    expect(hideHalfLine("| Ölçü | Değer |\n|---|--")).toBe("");
    const full = "Giriş\n\n| Ölçü | Değer |\n|---|---:|";
    expect(hideHalfLine(full)).toBe(full);
    expect(hideHalfLine(full + "\n")).toBe(full + "\n");
    // Hiza satırı hiç gelmeyen tek satır: boş satırdan sonra gösterilir.
    expect(hideHalfLine("| a | b |\n\n")).toBe("| a | b |\n\n");
  });
  it("yarım kod çitini bekletir", () => {
    expect(hideHalfFence("Betik:\n\n`")).toBe("Betik:\n\n");
    expect(hideHalfFence("Betik:\n\n``")).toBe("Betik:\n\n");
    expect(hideHalfFence("Betik:\n\n```pyt")).toBe("Betik:\n\n");
    expect(hideHalfFence("Betik:\n\n```python\nx = 1")).toBe("Betik:\n\n```python\nx = 1");
    expect(hideHalfFence("```py\nx = 1\n``")).toBe("```py\nx = 1\n");
    expect(hideHalfFence("```py\nx = 1\n```")).toBe("```py\nx = 1\n```");
    expect(hideHalfFence("Satır içi `kod")).toBe("Satır içi `kod");
  });
  it("tablo dışındaki metne dokunmaz", () => {
    expect(hideHalfLine("Merhaba dün")).toBe("Merhaba dün");
    expect(hideHalfLine(TABLE + "Son paragraf")).toBe(TABLE + "Son paragraf");
    expect(hideHalfLine(TABLE)).toBe(TABLE);
  });
  it("başlığı boş ilk sütun en uzun kelimesi sığacak kadar geniş (harf harf kırılmaz)", () => {
    const rows = [
      ["IELTS", "5.5", "6.5", "7.0", "6.0"],
      ["İş deneyimi", "yok", "yok", "yok", "başvuruda en az 6 ay"],
      [
        "Başvuru yolu · harç",
        "uni-assist · yok",
        "okulun portalı · yok",
        "uni-assist · yok",
        "yok",
      ],
    ];
    const g = columnWidths(["", "Uni Lübeck", "TU Hamburg", "TU Münih", "Uni Mannheim"], rows);
    // "deneyimi" 8 harf + hücre boşluğu; eski hesap bu sütuna %4 veriyordu
    expect(g[0]).toBeGreaterThanOrEqual(10);
    // sütunlar sabit ch; toplam sığmazsa tablo genişleyip yatay kayar
    expect(g.every((w) => Number.isInteger(w) && w >= 5)).toBe(true);
  });
  it("gövdede daha uzun kelime gelince yalnız o sütun genişler", () => {
    const head = ["Ölçüt", "Değer"];
    const [a1, b1] = columnWidths(head, [["Süre", "220 ms"]]);
    const [a2, b2] = columnWidths(head, [
      ["Süre", "220 ms"],
      ["Süre", "gerçekleştirilmesi"],
    ]);
    expect(a2).toBe(a1);
    expect(b2!).toBeGreaterThan(b1!);
  });
  it("URL ve satır içi kod sütunu aşırı genişletmez (çip ve kod kendi içinde bölünür)", () => {
    const [url] = columnWidths(
      ["Kaynak"],
      [["https://www.uni-luebeck.de/studium/master/bewerbung-zulassung"]],
    );
    const [code] = columnWidths(["Yol"], [["`apply.tuhh.de/portal/masters/informatik`"]]);
    const [word] = columnWidths(["Yol"], [["kısa"]]);
    expect(url).toBeLessThanOrEqual(20);
    expect(code).toBeLessThanOrEqual(16);
    expect(code!).toBeGreaterThan(word!);
  });
});
