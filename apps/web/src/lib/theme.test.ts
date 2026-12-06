import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { THEMES, themeScript } from "./theme";

// Satır içi betiği sahte tarayıcı nesneleriyle çalıştırır: seçim + cihaz teması → data-tema,
// tarayıcı çubuğu rengi ve masaüstü köprüsü.
function run(record: string | null, deviceDark: boolean) {
  const dataset: Record<string, string> = {};
  const meta = { content: "", setAttribute: (_: string, v: string) => (meta.content = v) };
  const bridge: string[] = [];
  const listeners: (() => void)[] = [];
  const win: Record<string, unknown> = {
    workspaceMasaustu: { temaAyarla: (t: string) => bridge.push(t) },
  };
  const mq = {
    matches: deviceDark,
    addEventListener: (_: string, f: () => void) => listeners.push(f),
  };
  new Function("document", "localStorage", "matchMedia", "window", themeScript)(
    { documentElement: { dataset }, getElementById: () => meta },
    { getItem: () => record },
    () => mq,
    win,
  );
  return { dataset, meta, kopru: bridge, mq, dinleyiciler: listeners, pencere: win };
}

describe("temaBetigi", () => {
  it("seçim yokken koyu temayla açılır", () => {
    expect(run(null, false).dataset).toEqual({ tema: "koyu", temaSecimi: "koyu" });
    expect(run(null, true).dataset.tema).toBe("koyu");
  });

  it("sistem seçiliyken cihaz temasını izler", () => {
    expect(run("sistem", true).dataset).toEqual({ tema: "koyu", temaSecimi: "sistem" });
    expect(run("sistem", false).dataset.tema).toBe("acik");
  });

  it("açık/koyu seçimi cihazı ezer", () => {
    expect(run("acik", true).dataset.tema).toBe("acik");
    expect(run("koyu", false).dataset.tema).toBe("koyu");
  });

  it("geçersiz kayıt sistem sayılır", () => {
    expect(run("mor", false).dataset.temaSecimi).toBe("sistem");
  });

  it("çubuk rengini ve masaüstü köprüsünü ayarlar", () => {
    const r = run("koyu", false);
    expect(r.meta.content).toBe("#191919");
    expect(r.kopru).toEqual(["koyu"]);
  });

  it("ek tema tabana oturur ve paleti işaretler", () => {
    expect(run("oled", false).dataset).toEqual({ tema: "koyu", palet: "oled", temaSecimi: "oled" });
    expect(run("gece", false).dataset).toEqual({ tema: "koyu", palet: "gece", temaSecimi: "gece" });
    expect(run("kagit", true).dataset).toEqual({
      tema: "acik",
      palet: "kagit",
      temaSecimi: "kagit",
    });
    expect(run("kontrast", false).dataset).toEqual({
      tema: "koyu",
      palet: "kontrast",
      temaSecimi: "kontrast",
    });
  });

  it("ek temada çubuk rengi temanın zemini, köprüye seçim gider", () => {
    const r = run("gece", false);
    expect(r.meta.content).toBe("#0f1420");
    expect(r.kopru).toEqual(["gece"]);
    expect(run("kagit", false).meta.content).toBe("#f7f4ee");
  });

  it("ek temadan tabana dönünce palet kalkar", () => {
    let record = "oled";
    const dataset: Record<string, string> = {};
    const win: Record<string, unknown> = {};
    new Function("document", "localStorage", "matchMedia", "window", themeScript)(
      { documentElement: { dataset }, getElementById: () => null },
      { getItem: () => record },
      () => ({ matches: true, addEventListener: () => {} }),
      win,
    );
    expect(dataset.palet).toBe("oled");
    record = "koyu";
    (win.__temaUygula as () => void)();
    expect(dataset).toEqual({ tema: "koyu", temaSecimi: "koyu" });
  });

  it("her ek temanın globals.css'te palet bloğu ve önizleme kapsamı var", () => {
    const css = readFileSync(join(__dirname, "..", "app", "globals.css"), "utf8");
    for (const [id, t] of Object.entries(THEMES)) {
      expect(css).toContain(`[data-onizleme="${id}"]`);
      if (id === t.base) continue;
      expect(css).toContain(`:root[data-palet="${id}"]`);
    }
  });

  it("sistem seçiliyken cihaz değişince yeniden uygular", () => {
    const r = run(null, false);
    r.mq.matches = true;
    r.dinleyiciler.forEach((f) => f());
    expect(r.dataset.tema).toBe("koyu");
    expect(typeof r.pencere.__temaUygula).toBe("function");
  });
});
