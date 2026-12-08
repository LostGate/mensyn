import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseBar, findBar, parseIndex, findReference, sadele } from "./reference-find";

const INDEX = `# Referanslar
Satır: \`- alan · konu · neyi alınır · #proje #ne-için · tarih\`

## Render
- render · kol-reel · Ürün render ışık/malzeme çıtası, her kenarda bevel · #ornek-proje #ışık #malzeme · 2026-10-19
- render · kol-al-yerlestir · Siyah fonda hareketli robot kol döngüsü · #ornek-proje #hareket · 2026-10-18

## Arayüz
- arayuz · ekip-gorunum · Ekip animasyonu: durum başına yüz ifadesi + renk · #workspace #hareket #renk · 2026-10-18

## Video
- video · gradyan-anlatimi · Türkçe adım adım kavram anlatımı, kelime kelime altyazı · #video-projesi #tipografi #kurgu · 2026-10-18

## Silinecek: ekibin kendi işi

render/eski-is · arayuz/eski-kart
- render · eski-is · Robot kol render ışık · #ornek-proje #ışık · 2026-10-01
- gorsel · sona-eklenen · Dosya sonuna eklenmiş yeni referans · 2026-10-22
`;

describe("referans bul", () => {
  const lines = parseIndex(INDEX);

  it("INDEX'i ayrıştırır; etiket ve tarihi ayırır, Silinecek listesini atlar, sona ekleneni alır", () => {
    expect(lines.map((s) => s.konu)).toEqual([
      "kol-reel",
      "kol-al-yerlestir",
      "ekip-gorunum",
      "gradyan-anlatimi",
      "sona-eklenen",
    ]);
    expect(lines[0]).toMatchObject({
      alan: "render",
      ne: "Ürün render ışık/malzeme çıtası, her kenarda bevel",
      etiketler: ["ornek-proje", "ışık", "malzeme"],
      tarih: "2026-10-19",
    });
  });

  it("Türkçe harf ve ekleri eşler", () => {
    expect(sadele("Işık Çıtası")).toBe("isik citasi");
    const r = findReference(lines, "Sample Robotics robot kol ürün render'ı, stüdyo ışığı", "K");
    expect(r[0]?.konu).toBe("kol-reel");
    expect(r[0]?.yol).toBe(join("K", "render", "kol-reel"));
  });

  it("üç örnek iş tarifinde doğru referansı ilk sıraya koyar; ilgisiz işte boş döner", () => {
    expect(findReference(lines, "Workspace arayüz kartı animasyonu", "K")[0]?.konu).toBe(
      "ekip-gorunum",
    );
    expect(findReference(lines, "Video Studio videosu altyazı", "K")[0]?.konu).toBe(
      "gradyan-anlatimi",
    );
    expect(findReference(lines, "muhasebe excel tablosu", "K")).toEqual([]);
  });

  it("en çok limit kadar döner", () => {
    expect(findReference(lines, "robot kol render hareket ışık", "K", { limit: 1 })).toHaveLength(
      1,
    );
  });
});

const BAR_UI = `# Çıta: Arayüz
anahtar: arayuz ui panel ekran workspace
canli: https://land-book.com/sections | https://mobbin.com/explore/web

> Bu liste alt sınırdır, şablon değildir.

## Neden iyi (ilke)
- Hiyerarşi ölçüyle kurulur.

## Çıta maddeleri
1. Boşluk tek ölçekten.
2. Kontrast ≥ 4,5:1.

## Çıta örnekleri (farklı tarzlar)
- Koyu: \`ornekler/arayuz-a.png\` — https://ornek.test/a
- Açık: \`ornekler/arayuz-b.png\` — https://ornek.test/b
`;
const BAR_REPORT = `# Çıta: Rapor
anahtar: rapor grafik tablo pdf

## Çıta maddeleri
1. Eksen 0'dan başlar.
`;

describe("çıta", () => {
  const ui = parseBar("arayuz", BAR_UI, "K/cita/arayuz.md", "K");
  const report = parseBar("rapor-grafik", BAR_REPORT, "K/cita/rapor-grafik.md", "K");

  it("anahtar, canlı bağlantı, madde sayısı ve örnekleri ayrıştırır", () => {
    expect(ui).toMatchObject({
      baslik: "Arayüz",
      maddeSayisi: 2,
      canli: ["https://land-book.com/sections", "https://mobbin.com/explore/web"],
      ornekler: [
        join("K", "cita", "ornekler", "arayuz-a.png"),
        join("K", "cita", "ornekler", "arayuz-b.png"),
      ],
    });
  });

  it("iş tarifine uyan alanı seçer; ilgisiz işte boş döner", () => {
    expect(findBar([ui, report], "Workspace onay paneli ekranı").map((c) => c.alan)).toEqual([
      "arayuz",
    ]);
    expect(findBar([ui, report], "pazar raporu grafikleri").map((c) => c.alan)).toEqual([
      "rapor-grafik",
    ]);
    expect(findBar([ui, report], "muhasebe e-postası")).toEqual([]);
  });
});

describe("referans komutu (uçtan uca)", () => {
  let root: string;
  const bin = resolve(
    import.meta.dirname,
    "..",
    "bin",
    process.platform === "win32" ? "referans.cmd" : "referans",
  );
  const run = (...args: string[]) =>
    execFileSync(
      process.platform === "win32" ? "cmd.exe" : bin,
      process.platform === "win32" ? ["/d", "/c", bin, ...args] : args,
      { encoding: "utf8", env: { ...process.env, REFERENCE_ROOT: root }, windowsHide: true },
    );

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "ws-ref-"));
    writeFileSync(join(root, "INDEX.md"), INDEX);
    mkdirSync(join(root, "cita"));
    writeFileSync(join(root, "cita", "arayuz.md"), BAR_UI);
    writeFileSync(join(root, "cita", "rapor-grafik.md"), BAR_REPORT);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("bul: yol ve neyi alınır satırıyla en uygun referansı yazar", () => {
    const output = run("bul", "robot kol ürün render ışığı");
    expect(output).toMatch(/^1\. render\/kol-reel — Ürün render ışık\/malzeme çıtası/);
    expect(output).toContain(join(root, "render", "kol-reel"));
    expect(output).not.toContain("eski-is");
  });

  it("bul --json ve uygun referans yok", () => {
    const json = JSON.parse(run("bul", "Video Studio videosu", "--json"));
    expect(json[0].konu).toBe("gradyan-anlatimi");
    expect(run("bul", "muhasebe excel").trim()).toBe("uygun referans yok");
  });

  it("bul: referanslardan sonra ilgili çıtayı, örneklerini ve canlı arama bağlantısını yazar", () => {
    const output = run("bul", "Workspace arayüz kartı animasyonu");
    expect(output).toMatch(/^1\. arayuz\/ekip-gorunum/);
    expect(output).toContain("Bar (a floor, not a template): arayuz — 2 item(s)");
    expect(output).toContain(join(root, "cita", "arayuz.md"));
    expect(output).toContain("arayuz-a.png · arayuz-b.png");
    expect(output).toContain("live search: https://land-book.com/sections");
    expect(output.indexOf("ekip-gorunum")).toBeLessThan(output.indexOf("Bar ("));
  });

  it("cita: yalnız çıtayı yazar; uygun yoksa söyler", () => {
    expect(run("cita", "pazar raporu grafiği")).toContain("rapor-grafik — 1 item(s)");
    expect(run("cita", "muhasebe excel").trim()).toBe("no suitable bar");
  });

  it("etiketler: kullanılan etiketleri sayar", () => {
    expect(run("etiketler")).toContain("#ornek-proje 2");
  });
}, 60_000);
