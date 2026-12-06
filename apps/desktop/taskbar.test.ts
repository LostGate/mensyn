import { describe, expect, it } from "vitest";
// @ts-expect-error — CommonJS modülü (tip bildirimi yok)
import { setupTaskbar, progress } from "./taskbar.cjs";

describe("görev çubuğu ilerlemesi (Arkada ne var)", () => {
  it("iş yok → çubuk kalkar; tahminli iş → dolan; tahminsiz → belirsiz; duraklatılmış ya da odak → sarı", () => {
    expect(progress({ calisan: [] })).toEqual({ ratio: -1, mode: "none" });
    expect(progress(null)).toEqual({ ratio: -1, mode: "none" });
    expect(
      progress({ calisan: [{ durum: "calisiyor", sureMs: 60_000, tahminMs: 240_000 }] }),
    ).toEqual({
      ratio: 0.25,
      mode: "normal",
    });
    // tahmin aşıldı: tam dolmaz (sahte "bitti" yok)
    expect(
      progress({ calisan: [{ durum: "calisiyor", sureMs: 500_000, tahminMs: 240_000 }] }).ratio,
    ).toBe(0.97);
    expect(progress({ calisan: [{ durum: "calisiyor", sureMs: 60_000 }] })).toEqual({
      ratio: 2,
      mode: "indeterminate",
    });
    expect(
      progress({ calisan: [{ durum: "duraklatildi", sureMs: 60_000, tahminMs: 120_000 }] }),
    ).toEqual({
      ratio: 0.5,
      mode: "paused",
    });
    expect(
      progress({ calisan: [{ durum: "calisiyor", sureMs: 1 }], odak: { acik: true } }).mode,
    ).toBe("paused");
  });

  it("pencereye yalnız durum değişince yazar; servis yoksa çubuğu kaldırır", async () => {
    const written: unknown[][] = [];
    const win = { isDestroyed: () => false, setProgressBar: (...a: unknown[]) => written.push(a) };
    let answer: unknown = { calisan: [{ durum: "calisiyor", sureMs: 1000 }] };
    const fetchFn = async () =>
      answer ? { ok: true, json: async () => answer } : Promise.reject(new Error("yok"));
    const dur = setupTaskbar({ window: () => win, base: "http://x", fetchFn });
    await new Promise((r) => setTimeout(r, 20));
    dur();
    expect(written).toEqual([[2, { mode: "indeterminate" }]]);
    answer = null;
    const dur2 = setupTaskbar({ window: () => win, base: "http://x", fetchFn });
    await new Promise((r) => setTimeout(r, 20));
    dur2();
    expect(written.at(-1)).toEqual([-1, { mode: "none" }]);
  });
});
