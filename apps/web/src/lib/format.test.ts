import { describe, expect, it } from "vitest";
import { brief, elapsed, parseDiffStat, relativeTime } from "./format";

describe("brief", () => {
  it("adım önekini atar ve dosya adındaki noktada bölmez", () => {
    const text =
      "Adım 1 tamamlandı: Envanter çıkarıldı ve `docs/reduktor/01-envanter.md` olarak commit'lendi. " +
      "cad (24), cad-v1 (24) ve stl (13) dosyaları tablolandı. Sayılar hafızayla uyuşuyor. ".repeat(
        3,
      );
    const out = brief(text, 160);
    expect(out.startsWith("Envanter çıkarıldı ve `docs/reduktor/01-envanter.md`")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(163);
  });
  it("kısa metni olduğu gibi döndürür", () => {
    expect(brief("Adım 2 tamamlandı. Kısa.")).toBe("Kısa.");
  });
});

describe("parseDiffStat", () => {
  it("dosya satırlarını ve özeti ayırır", () => {
    const stat = [
      " README.md            | 81 ++++++++++++++",
      " docs/a.md            | 10 +++++-----",
      " img/logo.png         | Bin 0 -> 1200 bytes",
      " 3 files changed, 86 insertions(+), 5 deletions(-)",
    ].join("\n");
    const r = parseDiffStat(stat);
    expect(r.files.map((f) => f.file)).toEqual(["README.md", "docs/a.md", "img/logo.png"]);
    expect(r.files[0]).toMatchObject({ changes: 81, plus: 81, minus: 0 });
    expect(r.files[1]).toMatchObject({ changes: 10, plus: 5, minus: 5 });
    expect(r.files[2]?.binary).toBe(true);
    expect(r.summary).toContain("3 files changed");
  });
  it("boş girdi", () => {
    expect(parseDiffStat(null)).toEqual({ files: [], summary: "" });
  });
});

describe("zaman", () => {
  const now = new Date("2026-09-26T10:00:00Z").getTime();
  it("göreli zaman Türkçe", () => {
    expect(relativeTime("2026-09-26T09:59:50Z", now)).toBe("az önce");
    expect(relativeTime("2026-09-26T09:50:00Z", now)).toBe("10 dakika önce");
    expect(relativeTime("2026-09-26T07:00:00Z", now)).toBe("3 saat önce");
  });
  it("geçen süre", () => {
    expect(elapsed("2026-09-26T09:59:30Z", now)).toBe("30 sn");
    expect(elapsed("2026-09-26T08:45:00Z", now)).toBe("1 sa 15 dk");
  });
});
