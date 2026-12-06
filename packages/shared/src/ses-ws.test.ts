import { describe, expect, it } from "vitest";
import { isInterrupting, voiceMarksHide, isEcho } from "./ses-ws";

const said = "Hemen bakıyorum. İkinci kart yarın geliyor, sonra montaja geçeriz.";

describe("yankı ve araya girme", () => {
  it("seslendirilen metnin kırıntısı yankıdır, araya girme değildir", () => {
    expect(isEcho("hemen bakıyorum", said)).toBe(true);
    expect(isEcho("kart yarın geliyor", said)).toBe(true);
    expect(isInterrupting("İkinci kart yarın", said)).toBe(false);
  });
  it("tek sözcük ya da boş ses araya girme sayılmaz", () => {
    expect(isInterrupting("dur", said)).toBe(false);
    expect(isInterrupting("", said)).toBe(false);
  });
  it("farklı ve yeterince uzun söz araya girmedir", () => {
    expect(isInterrupting("dur başka bir şey soracağım", said)).toBe(true);
    expect(isInterrupting("tamam yeter", "")).toBe(true);
  });
});

describe("sesliIsaretleriniGizle", () => {
  it("tamamlanan işaretleri siler, düz metne dokunmaz", () => {
    expect(voiceMarksHide("Bitti. [[sesli-bildir: Envanter bitti efendim.]]")).toBe(
      "Bitti.",
    );
    expect(voiceMarksHide("Görüşürüz. [[sesli-kapat]]")).toBe("Görüşürüz.");
    expect(voiceMarksHide("Dizi [0] ve [[bağlantı]]")).toBe("Dizi [0] ve [[bağlantı]]");
  });

  it("akış sürerken sondaki yarım işareti gizler, tamamlanmış metinde gizlemez", () => {
    expect(voiceMarksHide("Bitti. [[sesli-bil", true)).toBe("Bitti.");
    expect(voiceMarksHide("Bitti. [[sesli-bildir: Envanter", true)).toBe("Bitti.");
    expect(voiceMarksHide("Bitti. [[", true)).toBe("Bitti.");
    expect(voiceMarksHide("Liste [a", true)).toBe("Liste [a");
    expect(voiceMarksHide("Bitti. [[sesli-bil", false)).toBe("Bitti. [[sesli-bil");
  });
});
