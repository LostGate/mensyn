import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MAX_DELETE,
  isIntermediateFile,
  isIntermediateFolder,
  deliveryRoots,
  listDeliveries,
  listDeliveriesCached,
  resolveDeletions,
  resolveDelivery,
} from "./deliveries";

let ws: string;

beforeAll(() => {
  ws = mkdtempSync(join(tmpdir(), "teslim-"));
  const arm = join(ws, "projeler", "robot-projesi");
  mkdirSync(join(arm, "teslim", "alt"), { recursive: true });
  mkdirSync(join(arm, "gizli"), { recursive: true });
  writeFileSync(join(arm, "gizli", "sir.txt"), "sir");
  writeFileSync(join(arm, "teslim", "eski.pdf"), "a");
  writeFileSync(join(arm, "teslim", "alt", "yeni.md"), "# b");
  writeFileSync(join(arm, "teslim", ".gizli"), "x");
  utimesSync(join(arm, "teslim", "eski.pdf"), new Date(2026, 0, 1), new Date(2026, 0, 1));
  mkdirSync(join(ws, "projeler", "diger", "teslim"), { recursive: true });
  writeFileSync(join(ws, "projeler", "diger", "teslim", "not.txt"), "c");
  mkdirSync(join(ws, "sistem", "teslim"), { recursive: true });
  writeFileSync(join(ws, "sistem", "teslim", "rapor.png"), "d");
  try {
    symlinkSync(join(arm, "gizli"), join(arm, "teslim", "baglanti"), "junction");
  } catch {
    // Bağlantı oluşturulamıyorsa ilgili test yine anlamlıdır (dosya bulunamaz).
  }
});

afterAll(() => rmSync(ws, { recursive: true, force: true }));

function roots() {
  return deliveryRoots(ws, [
    {
      slug: "robot-projesi",
      name: "Örnek Proje",
      repoPath: join(ws, "projeler", "robot-projesi"),
      accentColor: "blue",
    },
    { slug: "workspace", name: "Workspace", repoPath: join(ws, "sistem") },
  ]);
}

describe("deliveryRoots", () => {
  it("DB projelerini ve kayıtsız proje klasörlerini birer kez içerir", () => {
    const r = roots();
    expect(r.map((x) => x.key)).toEqual(["robot-projesi", "workspace", "diger"]);
    expect(r[0].name).toBe("Örnek Proje");
  });
});

describe("listDeliveries", () => {
  it("tüm projelerin teslim dosyalarını en yeni üstte listeler, gizlileri atlar", () => {
    const list = listDeliveries(roots());
    const paths = list.map((d) => `${d.project}:${d.path}`);
    expect(paths).toContain("robot-projesi:alt/yeni.md");
    expect(paths).toContain("workspace:rapor.png");
    expect(paths).toContain("diger:not.txt");
    expect(paths.at(-1)).toBe("robot-projesi:eski.pdf");
    expect(paths.some((p) => p.includes(".gizli") || p.includes("sir.txt"))).toBe(false);
  });
});

describe("listDeliveriesCached", () => {
  it("3 sn içinde aynı listeyi verir, sonra yeni dosyayı görür", () => {
    const t0 = 1_000_000;
    const first = listDeliveriesCached(roots(), t0);
    writeFileSync(join(ws, "sistem", "teslim", "sonradan.txt"), "e");
    expect(listDeliveriesCached(roots(), t0 + 2_000)).toBe(first);
    const later = listDeliveriesCached(roots(), t0 + 3_500);
    expect(later.map((d) => d.path)).toContain("sonradan.txt");
  });
});

describe("resolveDelivery", () => {
  it("teslim klasöründeki dosyayı çözer", () => {
    expect(resolveDelivery(roots(), "robot-projesi", ["alt", "yeni.md"])).toMatch(/yeni\.md$/);
  });
  it("yol kaçışını, bilinmeyen projeyi ve gizli dosyayı reddeder", () => {
    const r = roots();
    expect(resolveDelivery(r, "robot-projesi", ["..", "gizli", "sir.txt"])).toBeNull();
    expect(resolveDelivery(r, "robot-projesi", ["..\\gizli\\sir.txt"])).toBeNull();
    expect(resolveDelivery(r, "robot-projesi", ["C:\\Windows\\win.ini"])).toBeNull();
    expect(resolveDelivery(r, "yok", ["eski.pdf"])).toBeNull();
    expect(resolveDelivery(r, "robot-projesi", [".gizli"])).toBeNull();
    expect(resolveDelivery(r, "robot-projesi", ["alt"])).toBeNull();
  });
  it("bağlantı üzerinden teslim dışına çıkmaz", () => {
    expect(resolveDelivery(roots(), "robot-projesi", ["baglanti", "sir.txt"])).toBeNull();
  });
});

describe("resolveDeletions", () => {
  it("yalnızca teslim klasörleri içindeki mevcut dosyaları mutlak yola çevirir", () => {
    const paths = resolveDeletions(roots(), [
      { project: "robot-projesi", path: "alt/yeni.md" },
      { project: "workspace", path: "rapor.png" },
      { project: "robot-projesi", path: "alt/yeni.md" },
    ]);
    expect(paths).toHaveLength(2);
    expect(paths![0]).toBe(join(ws, "projeler", "robot-projesi", "teslim", "alt", "yeni.md"));
  });

  it("biri bile kaçarsa hiçbirini kabul etmez", () => {
    const good = { project: "robot-projesi", path: "eski.pdf" };
    const badOnes = [
      "../gizli/sir.txt",
      "alt/../../gizli/sir.txt",
      "..\gizli\sir.txt",
      "alt\..\..\gizli\sir.txt",
      "C:\Windows\win.ini",
      "/etc/passwd",
      "baglanti/sir.txt",
      ".gizli",
      "alt",
      "yok.pdf",
    ];
    for (const path of badOnes) {
      expect(
        resolveDeletions(roots(), [good, { project: "robot-projesi", path }]),
        path,
      ).toBeNull();
    }
    expect(resolveDeletions(roots(), [good, { project: "yok", path: "eski.pdf" }])).toBeNull();
    expect(resolveDeletions(roots(), [])).toBeNull();
    expect(resolveDeletions(roots(), Array(MAX_DELETE + 1).fill(good))).toBeNull();
  });
});

describe("ara dosyalar", () => {
  it("kaynak/site klasörlerini ve sayfa kaynak dosyalarını listelemez", () => {
    const d = mkdtempSync(join(tmpdir(), "teslim-ara-"));
    try {
      const write = (path: string) => {
        mkdirSync(join(d, path, ".."), { recursive: true });
        writeFileSync(join(d, path), "x");
      };
      write("teklif/Teklif.pdf");
      write("teklif/kaynak/index.html");
      write("teklif/kaynak/img/logo.png");
      write("site/index.html");
      write("site/kapak.png");
      write("rapor/assets/grafik.png");
      write("rapor/rapor.pdf");
      write("rapor/stil.css");
      write("uygulama/node_modules/paket/index.js");
      write("sayfa_files/resim.png");
      write("referans-kaynaklari/liste.pdf");
      write("kok.png");
      const names = listDeliveries(
        [{ key: "x", name: "x", accentColor: null, repoPath: d, dir: d }],
        null,
      )
        .map((f) => f.path)
        .sort();
      expect(names).toEqual([
        "kok.png",
        "rapor/rapor.pdf",
        "referans-kaynaklari/liste.pdf",
        "teklif/Teklif.pdf",
      ]);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("kural adlara göre", () => {
    expect(
      ["kaynak", "IMG", "assets", "node_modules", "Sayfa_files"].every(isIntermediateFolder),
    ).toBe(true);
    expect(["referans-kaynaklari", "renderlar", "teslim"].some(isIntermediateFolder)).toBe(false);
    expect(["index.html", "stil.css", "app.js", "harita.js.map"].every(isIntermediateFile)).toBe(
      true,
    );
    expect(["rapor.pdf", "kapak.png", "veri.csv", "kurulum.exe"].some(isIntermediateFile)).toBe(
      false,
    );
  });
});
