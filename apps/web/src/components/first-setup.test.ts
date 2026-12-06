import { describe, expect, it } from "vitest";
import { replaceIdsWithNames, withLiveLabels } from "./first-setup";

describe("rol adları güncel kurulumdan", () => {
  it("karşılamada seçilen ad derlemede gömülü adın yerine geçer; ad yoksa sunucu adı kalır", () => {
    const roles = [
      { id: "calisan1", label: "Çalışan 1", model: "opus" },
      { id: "calisan2", label: "Çalışan 2", model: "opus" },
    ];
    const names: Record<string, string> = { calisan1: "Pixel" };
    const out = withLiveLabels(roles, (r) => names[r] ?? "");
    expect(out.map((r) => r.label)).toEqual(["Pixel", "Çalışan 2"]);
    expect(out[0]!.model).toBe("opus");
  });
});

describe("teknik kimlik yerine görünen ad", () => {
  const names = { calisan4: "Luna", calisan6: "Mochi", koordinator: "Koordinatör" };
  it("@rol görünen adla değişir", () => {
    expect(replaceIdsWithNames("@calisan4 işi aldı", names)).toBe("Luna işi aldı");
    expect(replaceIdsWithNames("stok işi `@calisan6`'da", names)).toBe("stok işi `Mochi`'da");
  });
  it("bilinmeyen @ ve e-posta dokunulmaz; adlar yoksa metin aynı", () => {
    expect(replaceIdsWithNames("@birisi ve a@b.com", names)).toBe("@birisi ve a@b.com");
    expect(replaceIdsWithNames("@calisan6", undefined)).toBe("@calisan6");
  });
});
