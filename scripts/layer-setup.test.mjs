import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { envFileFor } from "../packages/shared/src/yerlesim.mjs";
import { ensureExtensions, ensureSetupMode, migrate, moveEnvToConfig } from "./layer-setup.mjs";

const roots = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** Taşınmamış kurulum: `<kök>\system\.env`, `<kök>\data\setup.json`. */
function oldInstall({ setup = { surum: 1, durum: "hazir" } } = {}) {
  const root = mkdtempSync(join(tmpdir(), "katman-"));
  roots.push(root);
  mkdirSync(join(root, "system"), { recursive: true });
  mkdirSync(join(root, "data"), { recursive: true });
  writeFileSync(join(root, "system", ".env"), "WEB_PORT=4100\nDB_PATH=x\n");
  if (setup) writeFileSync(join(root, "data", "setup.json"), JSON.stringify(setup, null, 2));
  return root;
}

describe("moveEnvToConfig", () => {
  it("eski .env'i yedekleyip yeni yere taşır; çözümleyici yenisini okur", () => {
    const root = oldInstall();
    const r = moveEnvToConfig(join(root, "system"), { now: "20261206-120000" });
    expect(r.durum).toBe("tasindi");
    expect(existsSync(join(root, "system", ".env"))).toBe(false);
    expect(readFileSync(join(root, "data", "config", ".env"), "utf8")).toContain("WEB_PORT=4100");
    expect(
      readFileSync(join(root, "data", "backups", "layer-setup-20261206-120000", ".env"), "utf8"),
    ).toContain("DB_PATH=x");
    expect(envFileFor(join(root, "system"))).toBe(join(root, "data", "config", ".env"));
    expect(moveEnvToConfig(join(root, "system")).durum).toBe("eski-yok");
  });

  it("yeni yerde dosya varsa hiçbirine dokunmaz", () => {
    const root = oldInstall();
    mkdirSync(join(root, "data", "config"));
    writeFileSync(join(root, "data", "config", ".env"), "WEB_PORT=5000\n");
    expect(moveEnvToConfig(join(root, "system")).durum).toBe("yeni-var");
    expect(readFileSync(join(root, "system", ".env"), "utf8")).toContain("4100");
    expect(readFileSync(join(root, "data", "config", ".env"), "utf8")).toBe("WEB_PORT=5000\n");
  });

  it("deneme kipinde hiçbir şey yazmaz", () => {
    const root = oldInstall();
    expect(moveEnvToConfig(join(root, "system"), { dryRun: true }).durum).toBe("plan");
    expect(existsSync(join(root, "system", ".env"))).toBe(true);
    expect(existsSync(join(root, "data", "config"))).toBe(false);
  });
});

describe("ensureExtensions", () => {
  it("iskeleti ve ayrı git deposunu kurar; ikinci çalıştırma kullanıcı dosyasına dokunmaz", () => {
    const root = oldInstall();
    const first = ensureExtensions(root);
    const dir = join(root, "extensions");
    expect(first.git).toBe("yeni");
    expect(existsSync(join(dir, ".git"))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "mensyn.lock.json"), "utf8")).plugins).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual([
      ".git",
      ".gitignore",
      "README.md",
      "mensyn.lock.json",
      "overrides",
      "plugins",
    ]);

    writeFileSync(join(dir, "mensyn.lock.json"), '{"version":1,"plugins":[{"id":"benim"}]}');
    const second = ensureExtensions(root);
    expect(second.yazilan).toEqual([]);
    expect(second.git).toBe("var");
    expect(readFileSync(join(dir, "mensyn.lock.json"), "utf8")).toContain("benim");
  });
});

describe("ensureSetupMode", () => {
  it("mod yoksa yazar, diğer alanları korur; varsa dokunmaz", () => {
    const root = oldInstall({ setup: { surum: 1, durum: "hazir", kullanici: { ad: "Ada" } } });
    expect(ensureSetupMode(root, "developer").durum).toBe("yazildi");
    const setup = JSON.parse(readFileSync(join(root, "data", "setup.json"), "utf8"));
    expect(setup).toMatchObject({ mode: "developer", kullanici: { ad: "Ada" }, durum: "hazir" });
    expect(ensureSetupMode(root, "user")).toMatchObject({ durum: "var", mode: "developer" });
  });

  it("dosya yoksa ya da bozuksa dokunmaz", () => {
    const root = oldInstall({ setup: null });
    expect(ensureSetupMode(root, "developer").durum).toBe("dosya-yok");
    writeFileSync(join(root, "data", "setup.json"), "{bozuk");
    expect(ensureSetupMode(root, "developer").durum).toBe("bozuk");
    expect(readFileSync(join(root, "data", "setup.json"), "utf8")).toBe("{bozuk");
  });
});

describe("migrate (soğuk başlangıç)", () => {
  it("var olan kurulum: .env taşınır, extensions kurulur, mod developer; tekrar güvenli", () => {
    const root = oldInstall();
    const r = migrate(root, { git: false });
    expect(r.env.durum).toBe("tasindi");
    expect(r.mode).toMatchObject({ durum: "yazildi", mode: "developer" });
    expect(existsSync(join(root, "extensions", "mensyn.lock.json"))).toBe(true);
    const again = migrate(root, { git: false });
    expect(again.env.durum).toBe("eski-yok");
    expect(again.mode.durum).toBe("var");
    expect(again.extensions.yazilan).toEqual([]);
  });
});

describe("betikler: .env çözümleyici ve dışarı gönderim", () => {
  const scriptsDir = new URL(".", import.meta.url);
  const read = (name) => readFileSync(new URL(name, scriptsDir), "utf8");
  const ps = [
    "start.ps1",
    "stop.ps1",
    "live-update.ps1",
    "update.ps1",
    "tailscale-access.ps1",
    "claude-backend.ps1",
    "setup.ps1",
    "temiz-kurulum/paket/update.ps1",
  ];

  it("ayar okuyan betikler .env'i Resolve-EnvFile ile bulur (doğrudan system/.env okumaz)", () => {
    for (const name of ps) {
      // Tek istisna: canlı güncelleme geri alınınca eski koda .env kopyası ($legacyEnv).
      const text = read(name).replace(/^\s*\$legacyEnv = Join-Path \$root "\.env"\s*$/m, "");
      expect(text, name).toContain("function Resolve-EnvFile(");
      expect(text, name).not.toMatch(/Join-Path \$(root|system) "\.env"\)?\s*$/m);
    }
  });

  it("güncelleme betikleri uzak depoya kendiliğinden göndermez", () => {
    for (const name of ["update.ps1", "live-update.ps1"])
      expect(read(name), name).not.toMatch(/git\b[^\n]*\bpush\b/);
  });
});
