import { describe, expect, it } from "vitest";
import { axisTop, historyView, modelLabel, shownWorkerCount } from "./history-view";
import { periodView, addDay, type DailyData } from "./daily";

const today = "2026-11-26";
const data: DailyData = {};
for (let g = "2026-09-01"; g <= today; g = addDay(g, 1)) {
  const n = Number(g.slice(8));
  data[g] = {
    calisan1: { "claude-opus-5-5": [n, 10, 999, 3] },
    calisan6: { "claude-fable-5-2": [1, 2, 0, n] },
    "koordinator-workspace": { "claude-opus-5-5": [5, 5, 5, 5] },
    koordinator: { "claude-sonnet-5-5": [1, 0, 0, 1] },
    "video-hatti": { "claude-sonnet-5-5": [0, 0, 0, 7] },
    elle: { "?": [2, 0, 0, 0] },
  };
}
const scope: [string, string][] = [["2026-10-28", today]];
const label = { koordinatorler: "Koordinatörler", diger: "Diğer" };

describe("geçmiş görünümü", () => {
  for (const period of ["7g", "30g", "3a", "6a", "1y"] as const) {
    it(`${period}: çalışan + koordinatör + diğer toplamı genel toplama eşit`, () => {
      const v = historyView(
        periodView(data, scope, period, today),
        scope,
        () => undefined,
        label,
      );
      expect(v.roller.reduce((s, r) => s + r.toplam, 0)).toBe(v.toplam);
      for (const d of v.dilimler) expect(d.degerler.reduce((s, x) => s + x, 0)).toBe(d.toplam);
      // rol kartlarının dilim değerleri grafikteki dilim toplamlarını verir
      v.dilimler.forEach((d, i) =>
        expect(v.roller.reduce((s, r) => s + r.dilimler[i]!, 0)).toBe(d.toplam),
      );
      expect(v.modeller.reduce((s, m) => s + m.toplam, 0)).toBe(v.toplam);
      expect(v.turler.reduce((s, x) => s + x.toplam, 0)).toBe(v.toplam);
    });
  }

  it("6 çalışan her zaman, koordinatörler proje başına, kalanı tek Diğer", () => {
    const v = historyView(
      periodView(data, scope, "7g", today),
      scope,
      (s) => (s === "workspace" ? "Workspace" : undefined),
      label,
    );
    expect(v.roller.map((r) => r.ad)).toEqual([
      "Pixel",
      "Mochi",
      "Byte",
      "Nova",
      "Luna",
      "Bolt",
      "Workspace",
      "Genel",
      "Diğer",
    ]);
    expect(v.seriler.map((s) => s.id)).toEqual([
      "calisan1",
      "calisan2",
      "calisan3",
      "calisan4",
      "calisan5",
      "calisan6",
      "koordinatorler",
      "diger",
    ]);
    expect(v.modeller.map((m) => m.ad)).toContain("Bilinmeyen");
    expect(v.lider?.ad).toBe("Pixel");
  });

  it("veri yoksa lider ve özetler boş", () => {
    const v = historyView(periodView({}, [], "1y", today), [], () => undefined, label, 6);
    expect(v.lider).toBeNull();
    expect(v.toplam).toBe(0);
    expect(v.roller).toHaveLength(6);
    expect(v.kapsamBaslangici).toBeNull();
    // Ekip 3'e indiyse üç kart; verisi olan daha yüksek numaralı çalışan yine görünür.
    expect(historyView(periodView({}, [], "1y", today), [], () => undefined, label, 3).roller).toHaveLength(3);
    expect(shownWorkerCount(3, ["calisan1", "calisan8", "koordinator"])).toBe(8);
  });
});

it("etiketsiz model kimliğini okunur yapar", () => {
  expect(modelLabel("claude-opus-5")).toBe("Opus 5");
  expect(modelLabel("claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
});

describe("eksenTepesi", () => {
  it("en yüksek değerin hemen üstündeki sık adımı verir", () => {
    expect(axisTop(105_000_000)).toBe(120_000_000);
    expect(axisTop(130_000_000)).toBe(150_000_000);
    expect(axisTop(9_400_000_000)).toBe(10_000_000_000);
    expect(axisTop(200_000_000)).toBe(200_000_000);
    expect(axisTop(0)).toBe(1);
  });
  it("tepe her zaman değerin üstünde ya da eşit", () => {
    for (const v of [1, 7, 33, 999, 12_345, 4_100_000, 87_654_321]) {
      const m = axisTop(v);
      expect(m).toBeGreaterThanOrEqual(v);
      expect(m / v).toBeLessThan(1.35);
    }
  });
});
