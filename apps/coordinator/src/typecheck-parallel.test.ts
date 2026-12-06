// scripts/typecheck-parallel.mjs: typecheck betiği olan her paket aynı anda çalışır; biri düşerse çıkış 1.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(import.meta.dirname, "..", "..", "..", "scripts", "typecheck-parallel.mjs");
let root: string;

function paket(path: string, typecheck?: string) {
  mkdirSync(join(root, path), { recursive: true });
  writeFileSync(
    join(root, path, "package.json"),
    JSON.stringify({ name: path.replace("/", "-"), scripts: typecheck ? { typecheck } : {} }),
  );
}
const run = (...packages: string[]) =>
  spawnSync(process.execPath, [SCRIPT, ...packages], {
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, TYPECHECK_ROOT: root },
  });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "typecheck-paralel-"));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ workspaces: ["apps/*", "packages/*"] }),
  );
  paket("apps/bir", 'node -e "setTimeout(()=>{},300)"');
  paket("packages/iki", 'node -e "setTimeout(()=>{},300)"');
  paket("packages/betiksiz");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("typecheck-paralel", () => {
  it("typecheck betiği olan her paketi çalıştırır, hepsi geçerse 0", () => {
    const r = run();
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("✓ apps/bir typecheck");
    expect(r.stdout).toContain("✓ packages/iki typecheck");
    expect(r.stdout).not.toContain("betiksiz");
  });

  it("bir paket düşerse çıkış 1 ve hatası yazılır; diğerleri yine çalışır", () => {
    paket("packages/bozuk", "node -e \"console.log('TIP HATASI');process.exit(2)\"");
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("✗ packages/bozuk typecheck");
    expect(r.stdout).toContain("TIP HATASI");
    expect(r.stdout).toContain("✓ apps/bir typecheck");
  });

  it("argümanla verilen paketlere süzer (teslimde yalnız etkilenenler)", () => {
    const r = run("packages\\iki/");
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("✓ packages/iki typecheck");
    expect(r.stdout).not.toContain("apps/bir");
  });

  it("typecheck betiği olmayan paket istenirse hata verir", () => {
    const r = run("packages/betiksiz");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("typecheck betiği olmayan paket: packages/betiksiz");
  });
});
