import { describe, expect, it } from "vitest";
import type { Delivery } from "./deliveries";
import { groupDeliveries, matchesQuery } from "./deliveries-group";

function f(project: string, path: string, modifiedAt: string): Delivery {
  return {
    project,
    projectName: project === "kol" ? "Robotik Atölye" : "Workspace",
    accentColor: null,
    path,
    name: path.split("/").at(-1)!,
    size: 1,
    modifiedAt,
  };
}

describe("groupDeliveries", () => {
  const files = [
    f("kol", "rapor.pdf", "2026-09-27T06:01:00Z"),
    f("kol", "render/a.png", "2026-09-27T06:08:00Z"),
    f("kol", "render/b.png", "2026-09-27T06:09:00Z"),
    f("kol", "eski.md", "2026-09-26T10:00:00Z"),
    f("ws", "not.txt", "2026-09-27T07:00:00Z"),
  ];

  it("en son teslim alan proje önce; sayı ve son tarih doğru", () => {
    const g = groupDeliveries(files);
    expect(g.map((x) => [x.project, x.count, x.latest])).toEqual([
      ["ws", 1, "2026-09-27T07:00:00Z"],
      ["kol", 4, "2026-09-27T06:09:00Z"],
    ]);
    expect(g[1]!.name).toBe("Robotik Atölye");
  });

  it("kök dosyalar önce, alt klasörler ayrı; her grupta en yeni üstte", () => {
    const arm = groupDeliveries(files)[1]!;
    expect(arm.folders.map((x) => [x.folder, x.files.map((y) => y.name)])).toEqual([
      ["", ["rapor.pdf", "eski.md"]],
      ["render", ["b.png", "a.png"]],
    ]);
  });

  it("boş liste boş grup verir", () => {
    expect(groupDeliveries([])).toEqual([]);
  });
});

describe("matchesQuery", () => {
  it("yol ve proje adında Türkçe küçük harfle arar", () => {
    const d = f("kol", "render/Işık.png", "2026-09-27T06:08:00Z");
    expect(matchesQuery(d, "ışık")).toBe(true);
    expect(matchesQuery(d, "atöl")).toBe(true);
    expect(matchesQuery(d, "yok")).toBe(false);
    expect(matchesQuery(d, "  ")).toBe(true);
  });
});
