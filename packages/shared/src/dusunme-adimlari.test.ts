import { describe, expect, it } from "vitest";
import { thinkingSteps } from "./sohbet-ws";

describe("dusunmeAdimlari", () => {
  it("boş satırla ayrılan paragrafları adım yapar, kalın başlığı özet alır", () => {
    expect(
      thinkingSteps("**Planı kuruyorum**\nÖnce testlere bakacağım.\n\n**Kontrol**\n\nKısa not"),
    ).toEqual([
      { summary: "Planı kuruyorum", detail: ["Önce testlere bakacağım."] },
      { summary: "Kontrol" },
      { summary: "Kısa not" },
    ]);
  });
  it("uzun ya da çok satırlı paragrafı kısaltır, tamamını ayrıntıya koyar", () => {
    const long = "a".repeat(130);
    const [step] = thinkingSteps(long);
    expect(step!.summary).toHaveLength(120);
    expect(step!.summary.endsWith("…")).toBe(true);
    expect(step!.detail).toEqual([long]);
    expect(thinkingSteps("ilk\r\nikinci")).toEqual([{ summary: "ilk", detail: ["ilk", "ikinci"] }]);
  });
  it("boş metinde adım yok", () => {
    expect(thinkingSteps("  \n\n ")).toEqual([]);
  });
});
