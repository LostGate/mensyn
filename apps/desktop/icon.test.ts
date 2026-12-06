import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Uygulama simgesi uçtan uca bağlı mı: .ico gerekli boyutları taşıyor, pencere ve kısayol aynı dosyayı kullanıyor.
const desktop = __dirname;
const root = join(desktop, "..", "..");

function icoSizes(path: string): number[] {
  const b = readFileSync(path);
  expect(b.readUInt16LE(2)).toBe(1); // tür: simge
  const count = b.readUInt16LE(4);
  return Array.from({ length: count }, (_, i) => b[6 + i * 16] || 256);
}

describe("Mensyn simgesi", () => {
  it(".ico 16'dan 256'ya kadar katman taşır", () => {
    const sizes = icoSizes(join(desktop, "workspace.ico"));
    for (const b of [16, 24, 32, 48, 256]) expect(sizes).toContain(b);
  });

  it("Electron penceresi Windows'ta .ico kullanır", () => {
    const main = readFileSync(join(desktop, "main.cjs"), "utf8");
    expect(main).toContain('join(__dirname, "workspace.ico")');
  });

  it("web simge adresleri aynı sürüm etiketini taşır (eski simge önbellekten gelmesin)", () => {
    const web = join(root, "apps", "web");
    const version = /ICON_VERSION = "(\d+)"/.exec(
      readFileSync(join(web, "src", "lib", "icon.ts"), "utf8"),
    )?.[1];
    expect(version).toBeTruthy();
    const sw = readFileSync(join(web, "public", "sw.js"), "utf8");
    expect(sw).toContain(`/ikon-192.png?v=${version}`);
    expect(sw).toContain(`/bildirim-rozeti.png?v=${version}`);
    for (const file of ["layout.tsx", "manifest.ts"]) {
      const code = readFileSync(join(web, "src", "app", file), "utf8");
      expect(code).not.toMatch(/(?<!icon\()["']\/(ikon-\d+|apple-touch-icon)\.png["']/);
    }
  });

  it("açık pencere simge dosyası değişince simgeyi yeniler", () => {
    const main = readFileSync(join(desktop, "main.cjs"), "utf8");
    expect(main).toContain("win.setIcon(ICON)");
    expect(main).toContain("watchIcon();");
  });

  it("kısayol betiği aynı .ico'yu gösterir", () => {
    const script = readFileSync(join(root, "scripts", "desktop-shortcut.ps1"), "utf8");
    expect(script).toContain(String.raw`apps\desktop\workspace.ico`);
  });
});
