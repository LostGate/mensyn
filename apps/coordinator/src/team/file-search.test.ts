import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FileFinder, fileScore, sortFile } from "./file-search";

describe("dosyaPuani", () => {
  it("dosya adının başı, adın içi, yolun içi ve sıralı harf sırasıyla puanlanır", () => {
    const name = fileScore("src/sohbet.ts", "soh");
    const inside = fileScore("src/koordinator-sohbet.tsx", "soh");
    const onPath = fileScore("sohbet/ayar.ts", "soh");
    const ordered = fileScore("src/sunucu-oturum-hat.ts", "soh");
    expect(name).toBeGreaterThan(inside);
    expect(inside).toBeGreaterThan(onPath);
    expect(onPath).toBeGreaterThan(ordered);
    expect(ordered).toBeGreaterThan(0);
    expect(fileScore("src/a.ts", "zzz")).toBe(0);
  });

  it("büyük küçük harfe bakmaz", () => {
    expect(fileScore("README.md", "read")).toBeGreaterThan(5);
  });
});

describe("dosyaSirala", () => {
  const inventory = [
    { path: "sistem/apps/web/sohbet.ts", folder: false },
    { path: "projeler/robot-projesi/firmware/sohbet-notu.md", folder: false },
    { path: "projeler/robot-projesi/firmware/src/main.cpp", folder: false },
    { path: "veri/profil.md", folder: false },
  ];

  it("oturumun projesindeki dosyalar öne geçer", () => {
    const s = sortFile(inventory, "sohbet", "projeler/robot-projesi");
    expect(s.map((d) => d.path)).toEqual([
      "projeler/robot-projesi/firmware/sohbet-notu.md",
      "sistem/apps/web/sohbet.ts",
    ]);
  });

  it("proje oturumunda sorgu proje klasörüne göre yazılabilir", () => {
    const s = sortFile(inventory, "firmware/src", "projeler/robot-projesi");
    expect(s[0]!.path).toBe("projeler/robot-projesi/firmware/src/main.cpp");
  });

  it("sonuç sayısını sınırlar, ters eğik çizgiyi kabul eder", () => {
    expect(sortFile(inventory, "", null, 2)).toHaveLength(2);
    expect(sortFile(inventory, "web\\sohbet", null)[0]!.path).toBe("sistem/apps/web/sohbet.ts");
  });
});

describe("DosyaArayici", () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "ws-dosya-"));
    mkdirSync(join(root, "src", "alt"), { recursive: true });
    mkdirSync(join(root, "node_modules", "paket"), { recursive: true });
    mkdirSync(join(root, ".git"), { recursive: true });
    writeFileSync(join(root, "src", "alt", "hedef.ts"), "");
    writeFileSync(join(root, "node_modules", "paket", "hedef.js"), "");
    writeFileSync(join(root, ".git", "hedef"), "");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("klasörü gezer, bağımlılık ve git klasörlerini atlar", async () => {
    const paths = (await new FileFinder(root).ara("hedef")).map((d) => d.path);
    expect(paths).toEqual(["src/alt/hedef.ts"]);
  });

  it("klasörleri de önerir", async () => {
    const s = await new FileFinder(root).ara("alt");
    expect(s[0]).toEqual({ path: "src/alt", folder: true });
  });

  it("envanteri kısa süre önbellekte tutar", async () => {
    let now = 0;
    const a = new FileFinder(root, () => now);
    await a.ara("hedef");
    writeFileSync(join(root, "src", "yeni-hedef.ts"), "");
    expect((await a.ara("yeni-hedef")).length).toBe(0);
    now = 61_000;
    expect((await a.ara("yeni-hedef")).map((d) => d.path)).toEqual(["src/yeni-hedef.ts"]);
  });
});
