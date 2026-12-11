// Çevrilmiş talimatlarda eski komut/klasör adı ve çevrilmemiş Türkçe metin kalmasın (dil geçişi #142).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  knowledgeBaseTargets,
  scanFiles,
  scanText,
  report,
  defaultTargets,
} from "./instruction-scan.mjs";

const types = (text) => scanText(text).map((b) => `${b.tur}:${b.ad}`);

describe("talimat taraması", () => {
  it("depodaki istem tohumu ve CLAUDE.md temiz", () => {
    const result = scanFiles(defaultTargets());
    expect(report(result)).toBe("Talimat taraması temiz.");
  });

  it("eski komutları yakalar: komut, alt komut, bayrak ve işaret", () => {
    expect(types("Run `calisma ac sistem x` first.")).toEqual(
      expect.arrayContaining([
        "komut:komut calisma",
        expect.stringMatching(/^komut:alt komut calisma /),
      ]),
    );
    expect(types("then is teslim with the block")).toEqual([
      expect.stringMatching(/^komut:alt komut is /),
    ]);
    expect(types("Heavy: `nazik calistir -- npm test`")).toEqual(
      expect.arrayContaining(["komut:komut nazik"]),
    );
    expect(types("work open <repo> <topic> [--alan <folder>]")).toEqual(["komut:bayrak --alan"]);
    expect(types("add `# nazik-hafif` at the end")).toEqual(["komut:işaret # nazik-hafif"]);
    expect(types("`eda uretim <board>` makes Gerbers")).toEqual([
      expect.stringMatching(/^komut:alt komut eda /),
    ]);
  });

  it("eski klasör ve iş türü dosyası adlarını yakalar", () => {
    expect(types("drafts go to `C:\\Workspace\\veri\\gecici\\<topic>\\`")).toEqual(
      expect.arrayContaining(["klasör:klasör veri", "klasör:klasör veri/gecici"]),
    );
    expect(types("put it in the project's `teslim\\` folder")).toEqual([
      "klasör:klasör <depo>/teslim",
    ]);
    expect(types("bar `data\\references\\cita\\render.md`")).toEqual([
      "klasör:klasör veri/referanslar/cita",
    ]);
    expect(types("read `onay-karti.md` first")).toEqual(["klasör:iş türü onay-karti.md"]);
    expect(types("if the coordinator wrote `görsel-kalite`")).toEqual(
      expect.arrayContaining(["klasör:anahtar görsel-kalite"]),
    );
  });

  it("yeni adlar, ertelenen klasörler, kod adları ve bağlantılar bulgu değildir", () => {
    for (const clean of [
      "Run `work open <repo> <topic> [--scope <folder>]`, then `work land`.",
      "Heavy commands run with `throttle run -- …`; add `# throttle-light` on a false alarm.",
      "Projects live under `{{kok}}\\projects\\<name>\\`; code is `{{kok}}\\system\\`.",
      "Memory lives under `<repo>\\.memory\\` (`technical.md`, `decisions.md`).",
      "| `rules\\ekip\\` | `ortak.md` |",
      "Reports use `system\\packages\\belge\\rapor\\rapor.py`.",
      "`cad sw bilgi <file>` reports the bounding box.",
      "Record each item in the `cita.md` table and write `NEDEN.md`.",
      "Related: [[nazik-render-kurali]], [[tasarim-kurallari]]",
      "Final files go to `deliverables\\`; drafts to `C:\\Workspace\\data\\temp\\`.",
    ])
      expect(scanText(clean), clean).toEqual([]);
  });

  it("Türkçe metni yakalar; dil kuralı örneği ve koddan gelen işaretler izinli", () => {
    expect(types("İşi bitirince teslim et.")).toEqual(["türkçe:çevrilmemiş metin"]);
    expect(types("Kod ve testler birlikte gelir")).toEqual(["türkçe:çevrilmemiş metin"]);
    expect(
      scanText('Turkish when they write in Turkish (e.g. "şunu düzelt" → Turkish reply)'),
    ).toEqual([]);
    expect(scanText("If a `[Sistem bildirimi · {{hitap}} yazmadı]` arrives, act.")).toEqual([]);
    expect(scanText("Strength is the first tag: `#çıta` or `#örnek`.")).toEqual([]);
  });

  it("kayıt bölümü (Retler) talimat sayılmaz", () => {
    expect(
      scanText(
        "# Profile\n\nShort rule.\n\n## Retler (Onaylar sayfası)\n- 2026-10-10 · Ret: gerek yok",
      ),
    ).toEqual([]);
  });

  it("bilgi tabanı hedefleri iki düzende bulunur; günlük ve profil geçmişi taranmaz", () => {
    for (const [rules, identity, guide] of [
      ["kurallar", "kimlik", "BEYIN-NASIL.md"],
      ["rules", "identity", "README.md"],
    ]) {
      const kb = mkdtempSync(join(tmpdir(), "kb-tara-"));
      try {
        mkdirSync(join(kb, rules, "ekip"), { recursive: true });
        mkdirSync(join(kb, identity), { recursive: true });
        writeFileSync(join(kb, rules, "ekip", "ortak.md"), "Run `work land`.\n");
        writeFileSync(join(kb, rules, "DEGISIKLIK.md"), "Türkçe kayıt\n");
        writeFileSync(join(kb, identity, "profil-gecmis.md"), "eski satır\n");
        writeFileSync(join(kb, identity, "owner-profile.md"), "is teslim\n");
        writeFileSync(join(kb, guide), "ok\n");
        writeFileSync(join(kb, "INDEX.md"), "ok\n");
        const h = knowledgeBaseTargets(kb);
        expect(h.some((f) => f.endsWith("DEGISIKLIK.md"))).toBe(false);
        expect(h.some((f) => f.endsWith("profil-gecmis.md"))).toBe(false);
        expect(h.some((f) => f.endsWith(guide))).toBe(true);
        const result = scanFiles(h);
        expect(result.map((s) => s.dosya.endsWith("owner-profile.md"))).toEqual([true]);
      } finally {
        rmSync(kb, { recursive: true, force: true });
      }
    }
  });
});
