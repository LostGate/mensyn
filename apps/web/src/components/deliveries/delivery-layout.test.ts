import { describe, expect, it } from "vitest";
import type { Delivery } from "@/lib/deliveries";
import { archiveDaysLeft, edit, parentFolder } from "./delivery-layout";

const d = (project: string, path: string, modifiedAt: string, summary?: string): Delivery => ({
  project,
  projectName: project,
  accentColor: null,
  path,
  name: path.split("/").at(-1)!,
  size: 10,
  modifiedAt,
  ...(summary ? { ozet: summary } : {}),
});

describe("teslim düzeni", () => {
  it("üst klasörü bulur", () => {
    expect(parentFolder("a/b/c.png")).toBe("a");
    expect(parentFolder("c.png")).toBeNull();
  });

  it("aynı içerikli dosyaları tek öğede toplar, ilk görülen kalır", () => {
    const o = edit(
      [
        d("genel", "sunum/a.pptx", "2026-11-03", "x1"),
        d("genel", "eski/a.pptx", "2026-11-01", "x1"),
        d("kol", "b.pdf", "2026-11-02", "y2"),
      ],
      { withFolder: false },
    );
    expect(o).toHaveLength(2);
    expect(o[0]).toMatchObject({ tur: "dosya", file: { path: "sunum/a.pptx" } });
    expect(o[0]!.tur === "dosya" && o[0]!.copies.map((k) => k.path)).toEqual(["eski/a.pptx"]);
  });

  it("çok dosyalı klasörü en öndeki üyesinin yerinde tek öğe yapar", () => {
    const o = edit(
      [
        d("kol", "render/1.png", "2026-11-05"),
        d("kol", "rapor.pdf", "2026-11-04"),
        d("kol", "render/2.png", "2026-11-03"),
        d("kol", "tek/x.step", "2026-11-02"),
        d("genel", "render/3.png", "2026-11-01"),
      ],
      { withFolder: true },
    );
    expect(
      o.map((x) => (x.tur === "klasor" ? `[${x.klasor}:${x.files.length}]` : x.file.path)),
    ).toEqual(["[render:2]", "rapor.pdf", "tek/x.step", "render/3.png"]);
    expect(o[0]).toMatchObject({ modifiedAt: "2026-11-05", size: 20, project: "kol" });
  });

  it("klasörsüz modda her dosya ayrı kalır", () => {
    const o = edit([d("kol", "r/1.png", "1"), d("kol", "r/2.png", "2")], { withFolder: false });
    expect(o.every((x) => x.tur === "dosya")).toBe(true);
  });

  it("arşive kalan gün", () => {
    const now = Date.parse("2026-11-25T12:00:00Z");
    expect(archiveDaysLeft("2026-11-20T12:00:00Z", now)).toBe(9);
    expect(archiveDaysLeft("2026-10-01T00:00:00Z", now)).toBe(0);
  });
});
