// Artımlı test koşusunda istem .md'lerinin okuyan modüllere eşlenmesi (changed-readers.mjs).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RUNTIME_DATA, RUNTIME_READERS, changedBase, relatedArgs } from "./changed-readers.mjs";

const ROOT = resolve(import.meta.dirname, "..");

describe("artımlı koşuda çalışma anında okunan istem dosyaları", () => {
  it("--changed tabanı iki biçimde okunur", () => {
    expect(changedBase(["--project", "genel", "--changed", "abc123"])).toBe("abc123");
    expect(changedBase(["--changed=abc123"])).toBe("abc123");
    expect(changedBase(["apps/x.test.ts"])).toBeNull();
  });

  it("istem .md'si yoksa argümanlar aynen kalır", () => {
    expect(
      relatedArgs(["--changed", "abc"], ["apps/coordinator/src/work.ts", "docs/ci.md"]),
    ).toBeNull();
    expect(relatedArgs(["--changed", "abc"], ["packages/prompts/src/index.ts"])).toBeNull();
  });

  it("istem .md'si değişince değişenler ve okuyucular `related` ile koşar; diğer argümanlar korunur", () => {
    const args = relatedArgs(
      ["--project", "genel", "--changed", "abc", "--reporter=verbose"],
      ["packages\\prompts\\playbooks\\code.md", "apps/coordinator/src/work.ts"],
    );
    expect(args).toEqual([
      "related",
      "packages/prompts/playbooks/code.md",
      "apps/coordinator/src/work.ts",
      ...RUNTIME_READERS,
      "--run",
      "--project",
      "genel",
      "--reporter=verbose",
    ]);
  });

  it("istem klasörünü dosya olarak okuyan her kaynak okuyucu listesinde (yeni okuyucu eklenirse buraya)", () => {
    // packages/prompts'u yol olarak kuran kaynaklar: resolve(…, "packages", "prompts") ya da index.ts'nin ../<ad>.md'si
    const PATTERN =
      /["']packages["']\s*,\s*["']prompts["']|import\.meta\.dirname,\s*`\.\.\/\$\{\w+\}\.md`/;
    const found = [];
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (["node_modules", "dist", ".next", "out"].includes(e.name) || e.name.startsWith("."))
          continue;
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|mts|mjs|js)$/.test(e.name) && !/\.test\./.test(e.name)) {
          if (PATTERN.test(readFileSync(p, "utf8")))
            found.push(relative(ROOT, p).replace(/\\/g, "/"));
        }
      }
    };
    for (const d of ["apps", "packages", "scripts"]) walk(join(ROOT, d));
    expect(found.length).toBeGreaterThan(0);
    for (const f of found) expect(RUNTIME_READERS, f).toContain(f);
  });

  it("veri deseni istem .md'lerini kapsar, kaynak klasörünü değil", () => {
    expect(RUNTIME_DATA.test("packages/prompts/team/common.md")).toBe(true);
    expect(RUNTIME_DATA.test("packages/prompts/chat.md")).toBe(true);
    expect(RUNTIME_DATA.test("packages/prompts/src/notes.md")).toBe(false);
    expect(RUNTIME_DATA.test("docs/ci.md")).toBe(false);
  });
});
