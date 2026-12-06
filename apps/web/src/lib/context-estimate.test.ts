// Canlı döküm tahmini (2026-12-06): sabit kısım son /context'ten, mesajlar canlı toplamdan.
import { describe, expect, it } from "vitest";
import { estimateLive, fixedPart, ratioText, type EstimateBase } from "./context-estimate";

const base: EstimateBase = {
  toplam: 60_000,
  pencere: 400_000,
  yuzde: 15,
  kategoriler: [
    { ad: "System prompt", deger: "6k", oran: "1.5%", renk: "", g: "dolu", token: 6_000 },
    { ad: "System tools", deger: "30k", oran: "7.5%", renk: "", g: "dolu", token: 30_000 },
    { ad: "Messages", deger: "24k", oran: "6%", renk: "", g: "dolu", token: 24_000 },
    {
      ad: "MCP tools (deferred)",
      deger: "2k",
      oran: "",
      renk: "",
      g: "dolu",
      token: 2_000,
      ertelenmis: true,
    },
    { ad: "Free space", deger: "307k", oran: "77%", renk: "", g: "bos", token: 307_000 },
    { ad: "Autocompact buffer", deger: "33k", oran: "8%", renk: "", g: "pay", token: 33_000 },
  ],
};
const tok = (r: EstimateBase, ad: string) => r.kategoriler.find((k) => k.ad === ad)?.token;

describe("canlı döküm tahmini", () => {
  it("sabit kısım: mesajlar, boş alan, pay ve ertelenmiş hariç", () => {
    expect(fixedPart(base.kategoriler)).toBe(36_000);
  });

  it("mesajlar = canlı − sabit; boş alan = pencere − toplam − pay; yüzdeler yeniden", () => {
    const r = estimateLive(base, { total: 100_000, window: 400_000 });
    expect(r.estimated).toBe(true);
    expect(r.toplam).toBe(100_000);
    expect(r.yuzde).toBe(25);
    expect(tok(r, "Messages")).toBe(64_000);
    expect(tok(r, "System tools")).toBe(30_000);
    expect(tok(r, "Free space")).toBe(267_000);
    expect(tok(r, "Autocompact buffer")).toBe(33_000);
    expect(r.kategoriler.find((k) => k.ad === "Messages")?.oran).toBe("16.0%");
    // Ertelenmiş satır pencerede yer tutmaz: dokunulmaz.
    expect(r.kategoriler.find((k) => k.ertelenmis)).toEqual(base.kategoriler[3]);
  });

  it("pencere değiştiyse (model) yeni pencereye göre", () => {
    const r = estimateLive(base, { total: 100_000, window: 1_000_000 });
    expect(r.pencere).toBe(1_000_000);
    expect(r.yuzde).toBe(10);
    expect(tok(r, "Free space")).toBe(867_000);
  });

  it("canlı ölçümle aynıysa olduğu gibi; pencere bilinmiyorsa ölçümünki", () => {
    expect(estimateLive(base, { total: 60_000, window: 0 })).toEqual({ ...base, estimated: false });
  });

  it("canlı sabit kısmın altındaysa mesajlar 0 (eksiye düşmez)", () => {
    expect(tok(estimateLive(base, { total: 30_000, window: 400_000 }), "Messages")).toBe(0);
  });

  it("ölçümde Messages satırı yoksa eklenir", () => {
    const r = estimateLive(
      { ...base, kategoriler: base.kategoriler.filter((k) => k.ad !== "Messages") },
      { total: 50_000, window: 400_000 },
    );
    expect(tok(r, "Messages")).toBe(14_000);
  });

  it("yüzde yazımı Claude Code gibi", () => {
    expect(ratioText(100, 1_000_000)).toBe("<0.1%");
    expect(ratioText(2_900, 400_000)).toBe("0.7%");
    expect(ratioText(64_000, 400_000)).toBe("16.0%");
    expect(ratioText(1, 0)).toBe("");
  });
});

describe("canlı döküm: yuvarlama", () => {
  it("canlı toplam ölçümün yazım hassasiyeti içindeyse ölçüm olduğu gibi (53.7k ≈ 53 683)", () => {
    const r = estimateLive({ ...base, toplam: 53_700 }, { total: 53_683, window: 400_000 });
    expect(r.estimated).toBe(false);
    expect(
      estimateLive({ ...base, toplam: 53_700 }, { total: 53_800, window: 400_000 }).estimated,
    ).toBe(true);
  });
});
