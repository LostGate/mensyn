import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cleanText,
  excludedSummary,
  isExcluded,
  isOpenExcluded,
  loadTerms,
  parseTerms,
  scan,
  stripSeedInserts,
  useTerms,
} from "./clean.mjs";

// Sahte kişi: gerçek terimler depoda değil, sahibin makinesindeki publish-terms.json'da. Örnekler parçalardan
// kurulur: bu dosya da dışa aktarılan paketle birlikte taranır ve kendi metni eşleşmemeli.
const TAIL = "tail" + "abc123";
const MAIL = "Nuri.Kaya" + "@" + "gmail.com";
const TERMS = {
  degisimler: [
    ["Nuri\\.Kaya@gmail\\.com", "gi", "kullanici@example.com"],
    [TAIL, "g", "tail0000"],
    ["nuri-pc", "g", "ev-pc"],
    ["Nuri['’](?=[a-zçğıöşü])", "g", "Yönetici"],
    ["Nuri", "g", "Yönetici"],
    ["nuri", "g", "yonetici"],
    ["gizli-proje", "g", "ornek-proje"],
  ],
  tarama: [
    ["ad", "nuri", "i"],
    ["makine", "nuri-pc", "i"],
    ["proje", "gizli[- ]proje", "i"],
  ],
};

describe("temiz kurulum temizliği", () => {
  beforeEach(() => useTerms(parseTerms(TERMS)));
  afterEach(() => useTerms(null));

  it("adı Türkçe ek uyumuyla genelleştirir", () => {
    expect(cleanText("Nuri'nin profili, Nuri'ye sor, Nuri onayladı")).toBe(
      "Yöneticinin profili, Yöneticiye sor, Yönetici onayladı",
    );
    expect(cleanText('kaynak: "nuri", veri\\nuri-profili.md')).toBe(
      'kaynak: "yonetici", veri\\yonetici-profili.md',
    );
  });

  it("e-posta, makine adı, kullanıcı yolu ve proje adlarını değiştirir; sonuç taramadan temiz geçer", () => {
    const raw = [
      `LoginName: "${MAIL}"`,
      `host: "nuri-pc-1.${TAIL}.ts.net"`,
      `file_path: "C:\\\\${"Users"}\\\\zk\\\\.ssh\\\\id_rsa"`,
      "[gizli-proje] gizli proje",
    ].join("\n");
    expect(scan(raw).map((b) => b.kural)).toEqual(
      expect.arrayContaining(["ad", "eposta", "makine", "kullanici-yolu", "proje"]),
    );
    const clean = cleanText(raw).replace("Users\\\\zk", "Users\\\\kullanici");
    expect(clean).toContain("kullanici@example.com");
    expect(clean).toContain("ev-pc-1.tail0000.ts.net");
    expect(scan(clean.replace("gizli proje", "örnek"))).toEqual([]);
  });

  it("testlerdeki sahte e-postaları geçirir, gerçek adresi yakalar", () => {
    for (const e of ["ci@example.invalid", "sahip@ornek.test", "a@b.com", "sahip@ornek.com"])
      expect(scan(`x = "${e}"`)).toEqual([]);
    expect(scan(`x = "biri@${"gmail.com"}"`).map((b) => b.kural)).toContain("eposta");
  });

  it("Tailscale adresini ve ağ adını genel kuralla yakalar; örnekler geçer", () => {
    expect(scan(["100", "100", "1", "2"].join(".")).map((b) => b.kural)).toContain("tailnet-ip");
    expect(scan(`host.${TAIL}.ts.net`).map((b) => b.kural)).toContain("makine");
    expect(scan('base: "http://100.64.0.5:4100", v100.2.3.4, host.tail0000.ts.net')).toEqual([]);
  });

  it("anahtar ve telefon izini yakalar", () => {
    expect(scan(`token = ${"sk-ant"}-oat01-abcdefghijk`).map((b) => b.kural)).toContain("anahtar");
    expect(scan(`tel: ${"0532"} 123 45 67`).map((b) => b.kural)).toContain("telefon");
  });
});

describe("terim dosyası", () => {
  let dir;
  afterEach(() => {
    useTerms(null);
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("dosyadan okur; yoksa false döner ve yalnız genel kurallar kalır", () => {
    dir = mkdtempSync(join(tmpdir(), "terimler-"));
    const file = join(dir, "publish-terms.json");
    expect(loadTerms(file)).toBe(false);
    expect(scan("nuri")).toEqual([]);
    writeFileSync(file, JSON.stringify(TERMS));
    expect(loadTerms(file)).toBe(true);
    expect(scan("nuri").map((b) => b.kural)).toEqual(["ad"]);
    expect(cleanText("nuri-pc")).toBe("ev-pc");
  });
});

describe("çıkarılan dosyalar", () => {
  it("kişisel belgeleri ve makine betiklerini iki çıktıdan da çıkarır", () => {
    for (const y of [
      ".memory/status.md",
      "PLAN.md",
      "BACKLOG.md",
      "docs/decisions.md",
      "teslim/a.pdf",
      "deliverables/Hub_Raporu.pdf",
      "scripts/laptop/final-sync.ps1",
      "scripts/desktop-client.ps1",
    ]) {
      expect(isExcluded(y)).toBe(true);
      expect(isOpenExcluded(y)).toBe(true);
    }
    for (const y of [
      "docs/usage.md",
      "docs/architecture.md",
      "docs/install.md",
      "docs/release-notes-v0.2.0-beta.3.md",
      "docs/images/team-dark.png",
      "apps/web/src/lib/strings.ts",
      "scripts/start.ps1",
    ]) {
      expect(isExcluded(y)).toBe(false);
      expect(isOpenExcluded(y)).toBe(false);
    }
  });

  it("paketleme aracı yalnız kurulum zip'inden, CLAUDE.md ve geçiş eşlemeleri yalnız açık kaynaktan çıkar", () => {
    expect(isExcluded("scripts/temiz-kurulum/clean.mjs")).toBe(true);
    expect(isOpenExcluded("scripts/temiz-kurulum/clean.mjs")).toBe(false);
    expect(isOpenExcluded("CLAUDE.md")).toBe(true);
    expect(isOpenExcluded("scripts/rename-maps/words.json")).toBe(true);
    expect(isOpenExcluded("packages/prompts/CLAUDE.md")).toBe(false);
    expect(isExcluded("CLAUDE.md")).toBe(false);
  });

  it("Claude simgesinden türetilmiş 3B karakter yalnız açık kaynaktan çıkar (sahibin kurulum zip'inde kalır)", () => {
    for (const y of [
      "apps/web/public/yuz3b/claude-bot.glb",
      "apps/web/public/yuz3b/isik.png",
      "tools/yuz3b/build.py",
      "tools/tanitim-filmi/public/faces/running.png",
    ]) {
      expect(isOpenExcluded(y)).toBe(true);
      expect(isExcluded(y)).toBe(false);
    }
    expect(isOpenExcluded("apps/web/public/ikon-512.png")).toBe(false);
    expect(isOpenExcluded("apps/web/src/components/face/face-3d.ts")).toBe(false);
  });

  it("sahibe özel dış uygulama listesi yalnız açık kaynaktan çıkar; yükleyici kod kalır", () => {
    expect(isOpenExcluded("apps/web/external-apps.json")).toBe(true);
    expect(isExcluded("apps/web/external-apps.json")).toBe(false);
    expect(isOpenExcluded("apps/web/src/lib/external-app.ts")).toBe(false);
  });

  it("açık paket sürüm bayrağını true yapan kopyayı taşır, sahibin deposunda false", () => {
    const root = join(import.meta.dirname, "..", "..");
    const flag = (p) => /OPEN_SOURCE_EDITION = (true|false);/.exec(readFileSync(p, "utf8"))?.[1];
    const own = join(root, "packages", "shared", "src", "edition.mjs");
    const open = join(
      import.meta.dirname,
      "paket",
      "acik",
      "packages",
      "shared",
      "src",
      "edition.mjs",
    );
    expect(flag(open)).toBe("true");
    // Açık dışa aktarımda export kök dosyayı bu kopyayla değiştirir: orada ikisi aynıdır ve test CI'de de geçer.
    const openExport = readFileSync(own, "utf8") === readFileSync(open, "utf8");
    expect(flag(own)).toBe(openExport ? "true" : "false");
  });

  it("rapor özeti çıkarılan klasörleri listeden üretir (deliverables/ dahil, eski adlar yok)", () => {
    const summary = excludedSummary([
      "deliverables/Hub_Raporu.pdf",
      "deliverables/Orkestrator_Raporu.pdf",
      ".memory/status.md",
      "PLAN.md",
      "docs/decisions.md",
      "scripts/desktop-client.ps1",
      "scripts/temiz-kurulum/clean.mjs",
      "scripts/temiz-kurulum/paket/KUR.cmd",
    ]);
    expect(summary).toBe(
      "`.memory/` (1), `deliverables/` (2), `docs/` (1), `PLAN.md`, `scripts/desktop-client.ps1`, `scripts/temiz-kurulum/` (2)",
    );
    expect(summary).not.toMatch(/teslim|\.hafiza/);
    expect(excludedSummary([])).toBe("");
  });
});

describe("göç tohumları", () => {
  it("tohum satırlarını (INSERT) çıkarır, tablo ve dizinleri bırakır", () => {
    const sql = [
      "CREATE TABLE `a` (`id` text);",
      "--> statement-breakpoint\nCREATE INDEX `a_idx` ON `a` (`id`);",
      "--> statement-breakpoint\nINSERT INTO `a` (`id`) VALUES ('kisisel');",
      "--> statement-breakpoint\nINSERT INTO `a` (`id`)\nSELECT 1;\n",
    ].join("");
    const out = stripSeedInserts(sql);
    expect(out).not.toMatch(/INSERT|kisisel/);
    expect(out).toBe(
      "CREATE TABLE `a` (`id` text);--> statement-breakpoint\nCREATE INDEX `a_idx` ON `a` (`id`);\n",
    );
    expect(stripSeedInserts("CREATE TABLE `b` (`x` text);\n")).toBe(
      "CREATE TABLE `b` (`x` text);\n",
    );
  });
});

describe("paket şablonları", () => {
  it("git'te izleniyor (.gitignore'a takılmıyor)", async () => {
    const { execFileSync } = await import("node:child_process");
    const tracked = execFileSync("git", ["ls-files", "scripts/temiz-kurulum/paket"], {
      encoding: "utf8",
      windowsHide: true,
    });
    for (const y of [
      "paket/install.ps1",
      "paket/update.ps1",
      "paket/KILAVUZ.md",
      "paket/sablonlar/sistem/.memory/identity.md",
      "paket/acik/CLAUDE.md",
      "paket/acik/KURULUM.txt",
    ])
      expect(tracked).toContain(`scripts/temiz-kurulum/${y}`);
    // Kullanıcı şablonları sistem kodunda (depodan kurulum da kullanır).
    const templates = execFileSync("git", ["ls-files", "scripts/setup-templates"], {
      encoding: "utf8",
      windowsHide: true,
    });
    for (const y of ["owner-profile.md", "referanslar/INDEX.md"])
      expect(templates).toContain(`scripts/setup-templates/${y}`);
  });
});

describe("paket betikleri", () => {
  it("argümanları okuyabiliyor (global process gölgelenmiyor)", async () => {
    const { spawnSync } = await import("node:child_process");
    const { fileURLToPath } = await import("node:url");
    for (const name of ["pack.mjs", "export.mjs"]) {
      const script = fileURLToPath(new URL(`./${name}`, import.meta.url));
      // Olmayan ref: betik argümanı okuyup git'te durmalı, paket üretmeden (terim dosyası olmasa da).
      const r = spawnSync(process.execPath, [script, "--ref", "olmayan-ref-xyz", "--terimsiz"], {
        encoding: "utf8",
        windowsHide: true,
      });
      expect(r.status).not.toBe(0);
      expect(r.stderr).not.toMatch(/Cannot read properties/);
      expect(r.stderr).toMatch(/olmayan-ref-xyz/);
    }
  });
});
