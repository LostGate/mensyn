import { describe, expect, it } from "vitest";
import {
  degree,
  chartPath,
  throttleStatus,
  summary,
  temperatureTone,
  selectLayout,
  percent,
  type SistemOrnegi,
} from "./system-indicator";

const THRESHOLD = { uyari: 92, tehlike: 98 };

describe("sicaklikTonu", () => {
  it("nazik eşikleri: 92 uyarı, 98 tehlike; altı ve okunamayan nötr", () => {
    expect(temperatureTone(76, THRESHOLD)).toBe("normal");
    expect(temperatureTone(92, THRESHOLD)).toBe("uyari");
    expect(temperatureTone(97, THRESHOLD)).toBe("uyari");
    expect(temperatureTone(98, THRESHOLD)).toBe("tehlike");
    expect(temperatureTone(null, THRESHOLD)).toBe("normal");
    expect(temperatureTone(99, { uyari: null, tehlike: null })).toBe("normal");
  });
});

describe("biçim", () => {
  it("okunamayan değer tire, tahmin yok; yüzde Türkçe yazımla", () => {
    expect(percent(null)).toBe("—");
    expect(percent(7)).toBe("%7");
    expect(degree(undefined)).toBe("—");
    expect(degree(81)).toBe("81°");
  });
});

describe("yerlesimSec", () => {
  const line = { sol: 286, sag: 1221 };
  const middle = 818;
  const W = { tam: 189, kisa: 168, simge: 31 };
  // 1366 genişlik, kenar çubuğu açık: Genel | (boşluk) | Oturum · Bekleyen · Yenile · Kapat
  const items = [
    { sol: 286, sag: 406 },
    { sol: 656, sag: 799 },
    { sol: 811, sag: 946 },
    { sol: 958, sag: 1087 },
    { sol: 1099, sag: 1221 },
  ];

  it("orta doluysa iki grup arasındaki boşluğa, ortaya en yakın yere tam kipte yerleşir", () => {
    const y = selectLayout(line, middle, items, W);
    expect(y.kip).toBe("tam");
    // sağdaki öğeyle arasında 16 px kalır, hiçbir öğeye binmez
    expect(y.orta + W.tam / 2).toBeLessThanOrEqual(656 - 16);
    expect(y.orta - W.tam / 2).toBeGreaterThanOrEqual(406 + 16);
  });

  it("boş satırda tam ortada durur", () => {
    expect(selectLayout(line, middle, [], W)).toEqual({ kip: "tam", orta: middle });
  });

  it("boşluk daraldıkça kısa kipe, sonra simgeye geçer, hiç yer yoksa gizlenir", () => {
    const narrow = (gap: number) => [
      { sol: 286, sag: 600 },
      { sol: 600 + gap, sag: 1221 },
    ];
    expect(selectLayout(line, middle, narrow(200), W).kip).toBe("kisa");
    expect(selectLayout(line, middle, narrow(70), W).kip).toBe("simge");
    expect(selectLayout(line, middle, narrow(40), W).kip).toBeNull();
  });

  it("ölçülmemiş kip için tahmini genişlik kullanılır", () => {
    expect(selectLayout(line, middle, [], {}).kip).toBe("tam");
  });
});

const example = (t: number, cpu: number | null, gpu: number | null = 0): SistemOrnegi => ({
  t,
  makine: "laptop-1",
  cpu,
  cpuC: 70,
  cpuKaynak: "acpi",
  gpu,
  gpuC: 60,
  gpuAd: "RTX",
  esik: THRESHOLD,
  nazik: null,
});

describe("grafikYolu", () => {
  it("zamana göre çizer; okunamayan ya da kopuk örnekte çizgi kopar", () => {
    const now = 60_000;
    const { line } = chartPath(
      [example(0, 0), example(2000, 100), example(4000, null), example(6000, 50)],
      "cpu",
      now,
    );
    expect(line.match(/M/g)).toHaveLength(2);
    expect(line.startsWith("M0.0,27.0L4.0,1.0")).toBe(true);
    const disconnected = chartPath([example(0, 10), example(20_000, 10)], "cpu", now).line;
    expect(disconnected.match(/M/g)).toHaveLength(2);
  });
  it("veri yoksa boş", () => {
    expect(chartPath([], "gpu", 0)).toEqual({ line: "", alan: "" });
  });
});

describe("ozet", () => {
  it("ortalama ve en yüksek; okunamayan sayılmaz", () => {
    expect(summary([example(0, 10), example(1, null), example(2, 31)], "cpu")).toEqual({
      ort: 21,
      most: 31,
    });
    expect(summary([example(0, null)], "cpu")).toEqual({ ort: null, most: null });
  });
});

describe("nazikDurumu", () => {
  const name = (g: { etiket: string }) => g.etiket;
  it("sıcaklık yüzünden duraklatılan işin nedeni tehlike tonunda", () => {
    const [s] = throttleStatus(
      {
        slot: 1,
        sirada: 0,
        calisan: [
          { pid: 1, etiket: "render", sahipAdi: "Luna", durum: "duraklatildi", sicak: "99 °C" },
        ],
      },
      THRESHOLD,
      name,
    );
    expect(s).toEqual({
      is: "Luna · render",
      neden: "CPU sıcak (99 °C): duraklatıldı, 92 °C altında sürer",
      ton: "tehlike",
    });
  });
  it("test işi duraklamaz, yavaşlatılır; başka neden uyarı tonunda; normal iş nedensiz", () => {
    const r = throttleStatus(
      {
        slot: 2,
        sirada: 0,
        calisan: [
          { pid: 1, etiket: "vitest", tur: "test", durum: "calisiyor", sicak: "98 °C" },
          { pid: 2, etiket: "build", durum: "duraklatildi", duraklatan: "öncelikli iş" },
          { pid: 3, etiket: "x", durum: "calisiyor" },
        ],
      },
      THRESHOLD,
      name,
    );
    expect(r.map((x) => [x.is, x.neden, x.ton])).toEqual([
      ["vitest", "CPU sıcak (98 °C): test yavaşlatıldı", "tehlike"],
      ["build", "Duraklatıldı: öncelikli iş", "uyari"],
      ["x", null, "normal"],
    ]);
  });
  it("nazik verisi yoksa ya da slot boşsa satır yok", () => {
    expect(throttleStatus(null, THRESHOLD, name)).toEqual([]);
    expect(throttleStatus({ slot: 1, sirada: 0, calisan: [] }, THRESHOLD, name)).toEqual([]);
  });
});
