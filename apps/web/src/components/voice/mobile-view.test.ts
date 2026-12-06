import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MOBILE_QUERY } from "./mobile-view";

describe("sesli mod: telefon koşulu", () => {
  it("globals.css `mobil` değişkeniyle aynı (tam ekran perde yalnız telefonda)", () => {
    const css = readFileSync(resolve(__dirname, "..", "..", "app", "globals.css"), "utf8");
    const block = css.slice(
      css.indexOf("@custom-variant mobil {"),
      css.indexOf("@custom-variant masaustu"),
    );
    const queries = [...block.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1]!.trim());
    expect(queries).toEqual(MOBILE_QUERY.split(", ").map((s) => s.trim()));
  });
});
