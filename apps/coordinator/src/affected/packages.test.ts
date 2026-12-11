import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { incrementalCommand } from "../work";
import { affectedPackages, findPackage, readPackages, type WorkspacePackage } from "./packages";

/** Küçük monorepo: web → db (import), coordinator → db (package.json), db ← shared yok, tiktok bağımsız. */
let root: string;
let packages: WorkspacePackage[];

const write = (relPath: string, content: string) => {
  mkdirSync(dirname(join(root, relPath)), { recursive: true });
  writeFileSync(join(root, relPath), content);
};
const pkg = (name: string, extra: object = {}) =>
  JSON.stringify({ name: name, scripts: { typecheck: "tsc --noEmit" }, ...extra });

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "affected-"));
  write(
    "package.json",
    JSON.stringify({
      workspaces: ["apps/*", "packages/*", "tiktok"],
      scripts: { typecheck: "node scripts/typecheck-parallel.mjs", test: "vitest" },
    }),
  );
  write("apps/web/package.json", pkg("@workspace/web"));
  write("apps/web/src/a.ts", 'import { x } from "@workspace/db";\n');
  write(
    "apps/coordinator/package.json",
    pkg("@workspace/coordinator", { dependencies: { "@workspace/db": "*" } }),
  );
  write(
    "apps/coordinator/src/b.ts",
    "// @workspace/web yalnız yorumda geçer, sayılmaz\nexport const b = 1;\n",
  );
  write("packages/db/package.json", pkg("@workspace/db"));
  write("packages/db/index.ts", "export const x = 1;\n");
  write("packages/yazici/package.json", JSON.stringify({ name: "@workspace/yazici" })); // typecheck yok
  write("packages/yazici/y.mjs", 'import "../../packages/db/index.ts";\n');
  write("tiktok/package.json", pkg("tiktok"));
  // Göreli yolla başka pakete import (yol metninde "packages/yazici/" geçmez); paket içi göreli
  // import ve kardeş paketle aynı adlı iç klasör sayılmaz.
  write("packages/kart/package.json", JSON.stringify({ name: "@workspace/kart" }));
  write(
    "packages/kart/k.test.ts",
    'import { y } from "../yazici/y.mjs";\nimport { c } from "./c";\n',
  );
  write("apps/web/src/coordinator/card.ts", 'import { a } from "../coordinator/../a";\n');
  execFileSync("git", ["init", "-q"], { cwd: root, windowsHide: true });
  execFileSync("git", ["add", "."], { cwd: root, windowsHide: true });
  packages = readPackages(root);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("etkilenen paketler", () => {
  it("workspace klasörlerini ve dayanma ilişkisini (package.json + import) okur, yorumu saymaz", () => {
    const map = Object.fromEntries(packages.map((p) => [p.dir, p.dependsOn]));
    expect(Object.keys(map)).toEqual([
      "apps/coordinator",
      "apps/web",
      "packages/db",
      "packages/kart",
      "packages/yazici",
      "tiktok",
    ]);
    expect(map["apps/web"]).toEqual(["packages/db"]);
    expect(map["apps/coordinator"]).toEqual(["packages/db"]);
    expect(map["packages/yazici"]).toEqual(["packages/db"]); // klasör yoluyla import
    expect(map["packages/kart"]).toEqual(["packages/yazici"]); // göreli yolla import
    expect(map["packages/db"]).toEqual([]);
  });

  it("değişen paket ve ona dayananlar etkilenir; paket dışı dosya ayrı listelenir", () => {
    const e = affectedPackages(["packages/db/index.ts", "docs/x.md"], packages);
    expect(e.packages).toEqual([
      "apps/coordinator",
      "apps/web",
      "packages/db",
      "packages/kart",
      "packages/yazici",
    ]);
    expect(e.typecheckable).toEqual(["apps/coordinator", "apps/web", "packages/db"]);
    expect(e.outsidePackages).toEqual(["docs/x.md"]);
    expect(affectedPackages(["apps\\web\\src\\a.ts"], packages).packages).toEqual(["apps/web"]);
  });

  it("paketBul en uzun eşleşmeyi seçer, ön ek benzerliğine kanmaz", () => {
    expect(findPackage("apps/web/src/a.ts", ["apps", "apps/web"])).toBe("apps/web");
    expect(findPackage("apps/webx/a.ts", ["apps/web"])).toBeNull();
  });
});

describe("artımlı komut", () => {
  const e = (changed: string[]) => affectedPackages(changed, packages);

  it("test --changed ile, typecheck etkilenen paketlerle daralır; derleme etkilenmediyse atlanır", () => {
    const web = e(["apps/web/src/a.ts"]);
    expect(incrementalCommand(root, "npm test", "abc", web)).toBe("npm test -- --changed abc");
    expect(incrementalCommand(root, "npm run typecheck", "abc", web)).toBe(
      "npm run typecheck -- apps/web",
    );
    expect(incrementalCommand(root, "npm run build:web", "abc", web)).toBe("npm run build:web");
    const coord = e(["apps/coordinator/src/b.ts"]);
    expect(incrementalCommand(root, "npm run build:web", "abc", coord)).toBeNull();
    expect(incrementalCommand(root, "npm run lint", "abc", coord)).toBe("npm run lint");
  });

  it("yalnız paket dışı dosya değiştiyse typecheck ve derleme atlanır, test yine koşar", () => {
    const none = e(["docs/x.md"]);
    expect(incrementalCommand(root, "npm run typecheck", "abc", none)).toBeNull();
    expect(incrementalCommand(root, "npm run build:web", "abc", none)).toBeNull();
    expect(incrementalCommand(root, "npm test", "abc", none)).toBe("npm test -- --changed abc");
  });

  it("kök test betiği vitest değilse (node --test zinciri) test daralmaz, tam koşar", () => {
    const origRoot = mkdtempSync(join(tmpdir(), "affected-og-"));
    writeFileSync(
      join(origRoot, "package.json"),
      JSON.stringify({
        scripts: { test: "node --test pipeline/*.test.mjs && npm --prefix uygulama test" },
      }),
    );
    expect(incrementalCommand(origRoot, "npm test", "abc", e(["docs/x.md"]))).toBe("npm test");
  });
});
