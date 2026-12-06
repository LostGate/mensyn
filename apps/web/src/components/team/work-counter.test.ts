import { describe, expect, it } from "vitest";
import { durationText } from "./work-counter";

describe("kart çalışma süresi metni", () => {
  it("saniye, dakika ve saati kısa yazar; iki haneli dolgu ile genişlik sabit kalır", () => {
    expect(durationText(0, "tr")).toBe("0 sn");
    expect(durationText(12_400, "tr")).toBe("12 sn");
    expect(durationText(185_000, "tr")).toBe("3 dk 05 sn");
    expect(durationText(3_840_000, "tr")).toBe("1 sa 04 dk");
  });

  it("İngilizce arayüzde kısa birimler kullanır", () => {
    expect(durationText(12_400, "en")).toBe("12s");
    expect(durationText(185_000, "en")).toBe("3m 05s");
    expect(durationText(3_840_000, "en")).toBe("1h 04m");
  });

  it("saat farkıyla gelecekte görünen başlangıç eksi süre göstermez", () => {
    expect(durationText(-2_000, "tr")).toBe("0 sn");
  });
});
