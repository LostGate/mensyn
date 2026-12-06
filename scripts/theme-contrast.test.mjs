import { describe, expect, it } from "vitest";
import { BASE_KNOWN, measure } from "./theme-contrast.mjs";

// Tema kontrastı globals.css belirteçlerinden ölçülür: ek temalar eşiğin altına düşmez, taban temalara
// yeni eşik altı değer eklenmez.
describe("tema kontrastı", () => {
  const results = measure();
  const failing = (theme) =>
    results
      .find((r) => r.theme === theme)
      .rows.filter((x) => !x.pass)
      .map((x) => `${theme}:${x.fg}/${x.bg} ${x.ratio.toFixed(2)}`);

  it.each(["oled", "gece", "kagit", "kontrast"])("%s temasında bütün çiftler eşikte", (theme) => {
    expect(failing(theme)).toEqual([]);
  });

  it("Yüksek Kontrast'ta yazı ≥ 7:1 (AAA)", () => {
    const rows = results.find((r) => r.theme === "kontrast").rows.filter((x) => x.kind === "yazi");
    expect(rows.length).toBeGreaterThan(40);
    expect(Math.min(...rows.map((x) => x.ratio))).toBeGreaterThanOrEqual(7);
  });

  it("açık/koyu temada yalnız önceden bilinen eşik altı değerler var", () => {
    for (const theme of ["acik", "koyu"])
      for (const f of failing(theme)) expect(BASE_KNOWN.has(f.split(" ")[0])).toBe(true);
  });
});
