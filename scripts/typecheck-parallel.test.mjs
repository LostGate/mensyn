// typecheck-paralel: düz `tsc …` betiği iç npm'siz, tsc doğrudan node ile çalışır (2026-12-04 askı işi).
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { typecheckCommand } from "./typecheck-parallel.mjs";

const SCRIPT = resolve(import.meta.dirname, "typecheck-parallel.mjs");
let root;

const paket = (path, typecheck) => {
  mkdirSync(join(root, path), { recursive: true });
  writeFileSync(join(root, path, "package.json"), JSON.stringify({ scripts: { typecheck } }));
};
// sahte tsc: argümanlarını ve çalıştığı klasörü yazar, 2 ile çıkar (tsc hata kodu gibi)
const fakeTsc = () => {
  mkdirSync(join(root, "node_modules", "typescript", "bin"), { recursive: true });
  writeFileSync(
    join(root, "node_modules", "typescript", "bin", "tsc"),
    'console.log("TSC", process.argv.slice(2).join(" "), require("path").basename(process.cwd())); process.exit(2);',
  );
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "typecheck-komut-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["apps/*"] }));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("typecheckKomutu", () => {
  it("düz tsc betiği: kabuksuz node + typescript/bin/tsc, argümanlar korunur", () => {
    fakeTsc();
    paket("apps/a", "tsc --noEmit -p tsconfig.build.json");
    const k = typecheckCommand("apps/a", root);
    expect(k.shell).toBe(false);
    expect(k.cmd).toBe(process.execPath);
    expect(k.args).toEqual([
      join(root, "node_modules", "typescript", "bin", "tsc"),
      "--noEmit",
      "-p",
      "tsconfig.build.json",
    ]);
  });

  it("zincirli betik ya da tsc kurulu değilse eskisi gibi npm run typecheck", () => {
    paket("apps/a", "tsc --noEmit");
    expect(typecheckCommand("apps/a", root)).toEqual({
      cmd: "npm run typecheck",
      args: [],
      shell: true,
    });
    fakeTsc();
    paket("apps/b", "next typegen && tsc --noEmit");
    expect(typecheckCommand("apps/b", root).shell).toBe(true);
  });

  it("uçtan uca: tsc paket klasöründe çalışır, hatası çıkış 1 ve çıktıda görünür", () => {
    fakeTsc();
    paket("apps/a", "tsc --noEmit");
    const r = spawnSync(process.execPath, [SCRIPT, "apps/a"], {
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, TYPECHECK_ROOT: root },
      timeout: 60_000,
    });
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(r.stdout).toContain("✗ apps/a typecheck");
    expect(r.stdout).toContain("TSC --noEmit a");
  });
});
