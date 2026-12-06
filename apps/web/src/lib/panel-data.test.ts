import { describe, expect, it } from "vitest";
import { fileType, dailyBreakdown, dailySeries, lastDays, trend, byType } from "./panel-data";

// 2026-10-07 12:00 İstanbul (UTC+3)
const now = Date.parse("2026-10-07T09:00:00Z");

describe("panel verisi", () => {
  it("son günleri İstanbul saatine göre verir", () => {
    expect(lastDays(3, now)).toEqual(["2026-10-05", "2026-10-06", "2026-10-07"]);
    // UTC'de 6 Ekim 22:30 = İstanbul'da 7 Ekim 01:30
    expect(dailySeries(["2026-10-06T22:30:00Z", "2026-10-06T20:00:00Z", null], 2, now)).toEqual([
      1, 1,
    ]);
  });

  it("dönem trendini hesaplar", () => {
    const series = [1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2];
    expect(trend(series)).toEqual({ simdi: 14, once: 7, fark: 100 });
    expect(trend([0, 0, 3], 1)).toEqual({ simdi: 3, once: 0, fark: null });
  });

  it("günlük kırılım ve dosya türleri", () => {
    const k = dailyBreakdown(
      [
        { z: "2026-10-07T08:00:00Z", p: "a" },
        { z: "2026-10-07T08:00:00Z", p: "b" },
        { z: "2026-10-06T08:00:00Z", p: "a" },
        { z: "2026-09-01T08:00:00Z", p: "a" },
      ],
      (o) => o.z,
      (o) => o.p,
      2,
      now,
    );
    expect(k).toEqual([
      { gun: "2026-10-06", degerler: { a: 1 } },
      { gun: "2026-10-07", degerler: { a: 1, b: 1 } },
    ]);
    expect(fileType("Rapor.PDF")).toBe("pdf");
    expect(fileType("kol.step")).toBe("model");
    expect(byType(["a.png", "b.png", "c.md", "d.bin"])).toEqual([
      { tur: "gorsel", n: 2 },
      { tur: "belge", n: 1 },
      { tur: "diger", n: 1 },
    ]);
  });
});

describe("panel sayfa verisi", async () => {
  const { statusData, deliveryData } = await import("./panel-page-data");
  const item = (status: string, finishedAt: string | null, startedAt: string | null = null) =>
    ({ status, finishedAt, startedAt }) as never;
  const file = (project: string, name: string, modifiedAt: string, size = 10) =>
    ({
      project,
      projectName: project.toUpperCase(),
      accentColor: null,
      name,
      path: name,
      size,
      modifiedAt,
    }) as never;

  it("Durum KPI'ları ve günlük akış", () => {
    const d = statusData(
      [
        item("bitti", "2026-10-07T08:00:00Z"),
        item("bitti", "2026-10-06T08:00:00Z"),
        item("takildi", "2026-10-07T08:00:00Z"),
        item("suruyor", null, "2026-10-07T07:00:00Z"),
        item("onay_bekliyor", "2026-10-05T08:00:00Z"),
      ],
      [file("a", "x.pdf", "2026-10-07T08:00:00Z")],
      now,
    );
    expect(d.biten.deger).toBe(2);
    expect(d.suren.deger).toBe(1);
    expect(d.onay.deger).toBe(1);
    expect(d.teslim.deger).toBe(1);
    expect(d.biten.seri).toHaveLength(14);
    expect(d.akis.at(-1)!.degerler).toEqual({ bitti: 1, takildi: 1 });
  });

  it("Teslim özetleri", () => {
    const t = deliveryData(
      [
        file("a", "x.pdf", "2026-10-07T08:00:00Z", 5),
        file("b", "y.png", "2026-09-01T08:00:00Z", 7),
      ],
      now,
    );
    expect(t).toMatchObject({ toplam: 2, proje: 2, boyut: 12 });
    expect(t.hafta.deger).toBe(1);
    expect(t.projeler.map((p) => p.etiket)).toEqual(["A", "B"]);
    expect(t.turler).toEqual([
      { tur: "pdf", n: 1 },
      { tur: "gorsel", n: 1 },
    ]);
  });
});
