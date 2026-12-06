import { describe, expect, it } from "vitest";
import { flowSummary } from "./stream-status";

describe("akış durum satırı", () => {
  it("süreyi tam saniyeye yuvarlar, etiketi ekler", () => {
    expect(flowSummary(8.7, "Düşünüyor")).toBe("8 sn · Düşünüyor");
    expect(flowSummary(-1, "Düşünüyor")).toBe("0 sn · Düşünüyor");
    expect(flowSummary(3)).toBe("3 sn");
  });
  it("token varsa etiketin yerine token sayısını yazar", () => {
    expect(flowSummary(13, "Düşünüyor", 78)).toBe("13 sn · 78 token");
    expect(flowSummary(20, "Düşünüyor", 1250)).toBe("20 sn · 1.250 token");
    expect(flowSummary(5, "Düşünüyor", 0)).toBe("5 sn · Düşünüyor");
  });
});
