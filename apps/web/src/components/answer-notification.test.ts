import { describe, expect, it } from "vitest";
import { REPEAT_MS, notificationText, filterRepeat, newPending } from "./answer-notification";

describe("notificationText", () => {
  it("ne beklendiğini türe göre söyler", () => {
    expect(notificationText({ from: "Luna", summary: "Komut: npm install", kind: "izin" })).toBe(
      "Luna izin istiyor: npm install",
    );
    expect(
      notificationText({ from: "Luna", summary: "Dosya düzenleme: apps/a.ts", kind: "izin" }),
    ).toBe("Luna izin istiyor: Dosya düzenleme · apps/a.ts");
    expect(
      notificationText({ from: "Pixel", summary: "Kapak için koyu mu açık mı?", kind: "anket" }),
    ).toBe("Pixel soruyor: Kapak için koyu mu açık mı?");
    expect(notificationText({ from: "Koordinatör", summary: "Logo", kind: "onay-karti" })).toBe(
      "Koordinatör onayınızı bekliyor: Logo",
    );
  });

  it("ham afiş metni ve yedek özet bildirime girmez", () => {
    // 2026-12-03 ekran görüntüsündeki gövde.
    const poster =
      "⎿ ▐▛███▜▌ Claude Code v2.1.334: ▝▜█████▛▘ Opus 5.5 with high effort · Claude Max";
    expect(notificationText({ from: "Luna", summary: poster, kind: "izin" })).toBe(
      "Luna izin bekliyor",
    );
    expect(notificationText({ from: "Luna", summary: poster, kind: "soru" })).toBe(
      "Luna cevabınızı bekliyor",
    );
    expect(notificationText({ from: "Luna", summary: "Cevabınızı bekliyor", kind: "soru" })).toBe(
      "Luna cevabınızı bekliyor",
    );
    expect(notificationText({ from: "Luna", summary: "İzin onayı bekliyor", kind: "izin" })).toBe(
      "Luna izin bekliyor",
    );
  });

  it("uzun özet Electron başlık sınırına (120) sığar", () => {
    const m = notificationText({ from: "Luna", summary: `Soru ${"x".repeat(300)}?`, kind: "soru" });
    expect(m.length).toBeLessThanOrEqual(120);
  });
});

describe("filterRepeat", () => {
  it("aynı metin süre dolana dek bir kez; aynı turdaki kopya tek", () => {
    const last = new Map<string, number>();
    expect(filterRepeat(["A", "A", "B"], last, 0)).toEqual(["A", "B"]);
    expect(filterRepeat(["A"], last, REPEAT_MS - 1)).toEqual([]);
    expect(filterRepeat(["A"], last, REPEAT_MS)).toEqual(["A"]);
  });
});

const event = (...keys: string[]) => ({
  count: keys.length,
  items: keys.map((key) => ({ key: key, summary: "?", from: "Pixel", project: null })),
});

describe("newPending", () => {
  it("açılışta bekleyen bildirilmez; yeni bekleyen bir kez, kalkıp yeniden gelen yeniden", () => {
    const g = new Set<string>();
    expect(newPending(event("soru:calisan1:z1"), g, true)).toEqual([]);
    expect(newPending(event("soru:calisan1:z1"), g, false)).toEqual([]);
    expect(
      newPending(event("soru:calisan1:z1", "izin:calisan2:z2"), g, false).map((o) => o.key),
    ).toEqual(["izin:calisan2:z2"]);
    expect(newPending(event(), g, false)).toEqual([]);
    expect(newPending(event("izin:calisan2:z2"), g, false).map((o) => o.key)).toEqual([
      "izin:calisan2:z2",
    ]);
    expect(newPending(null, g, false)).toEqual([]);
  });
});
