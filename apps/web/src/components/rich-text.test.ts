import { describe, expect, it } from "vitest";
import { splitBullets } from "./rich-text";

describe("splitBullets", () => {
  it("satır içi kalın etiketli maddeleri ayırır", () => {
    const r = splitBullets("**A:** bir - **B:** iki - **C:** üç");
    expect(r.intro).toBe("");
    expect(r.items).toEqual(["**A:** bir", "**B:** iki", "**C:** üç"]);
  });
  it("girişi korur", () => {
    const r = splitBullets("Notlar - **A:** bir - **B:** iki");
    expect(r.intro).toBe("Notlar");
    expect(r.items).toHaveLength(2);
  });
  it("satır başı tire maddeleri", () => {
    const r = splitBullets("Giriş\n- bir\n- iki");
    expect(r).toEqual({ intro: "Giriş", items: ["bir", "iki"] });
  });
  it("madde yoksa düz metin", () => {
    expect(splitBullets("tek cümle - ara tire")).toEqual({
      intro: "tek cümle - ara tire",
      items: [],
    });
  });
});
