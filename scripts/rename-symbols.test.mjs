import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { renameSymbols } from "./rename-symbols.mjs";

const folders = [];
afterEach(() => {
  for (const k of folders.splice(0)) rmSync(k, { recursive: true, force: true });
});

const setup = (files) => {
  const root = mkdtempSync(join(tmpdir(), "rename-sym-"));
  folders.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "esnext",
        moduleResolution: "bundler",
        target: "es2022",
        strict: true,
        allowJs: true,
        noEmit: true,
      },
      include: ["src"],
    }),
  );
  const git = (...a) => execFileSync("git", a, { cwd: root, stdio: "pipe", windowsHide: true });
  git("init", "-q");
  git("add", "-A");
  return root;
};
const read = (root, path) => readFileSync(join(root, path), "utf8");

const FILES = {
  "src/a.ts": [
    "// ozet burada yorum",
    "export function ozet(x: number) { return x; }",
    "export const ozetSayisi = 1;",
    "export interface Kayit { ozet: string }",
    "",
  ].join("\n"),
  "src/b.ts": [
    'import { ozet, ozetSayisi, type Kayit } from "./a";',
    "const baslik = 'ozet';",
    "export const k: Kayit = { ozet: baslik };",
    "const ozetim = 1;",
    "export const m = { ozetim, v: ozet(ozetSayisi) };",
    "",
  ].join("\n"),
  "src/c.mjs": "/** @param {number} x */\nexport function ozetle(x) { return x; }\n",
  "src/c.d.mts": "export function ozetle(x: number): number;\n",
  "src/d.ts": 'import { ozetle } from "./c.mjs";\nexport const z = ozetle(1);\n',
};

describe("rename-symbols", () => {
  it("simge, kisa yazim, dize ve yorum", async () => {
    const root = setup(FILES);
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      map: { symbols: { ozet: "summary" }, files: {} },
      words: { ozet: "summary" },
    });
    expect(r.errors).toEqual([]);
    const a = read(root, "src/a.ts");
    const b = read(root, "src/b.ts");
    expect(a).toContain("export function summary(");
    expect(a).toContain("// ozet burada yorum");
    expect(a).toContain("summarySayisi");
    expect(b).toContain('import { summary, summarySayisi, type Kayit } from "./a";');
    expect(b).toContain("const baslik = 'ozet';");
    expect(b).toContain("{ summary: baslik }");
    expect(b).toContain("{ ozetim, v: summary(summarySayisi) }");
    expect(r.symbolsRenamed).toBe(3);
    expect(r.warnings.join("\n")).toContain('"ozet"');
  });

  it("kisa yazim: { ozetim } -> { ozetim: mine }", async () => {
    const root = setup(FILES);
    await renameSymbols({
      root: root,
      scope: ["src"],
      map: { symbols: { ozetim: "mine" }, files: {} },
    });
    expect(read(root, "src/b.ts")).toContain("{ ozetim: mine,");
  });

  it("dosya adi: import yolu guncellenir, .d.mts ve test kardesi tasinir", async () => {
    const root = setup({ ...FILES, "src/a.test.ts": 'import { ozet } from "./a";\nozet(1);\n' });
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      map: { symbols: {}, files: { "src/a.ts": "src/alpha.ts", "src/c.mjs": "src/gamma.mjs" } },
    });
    expect(r.errors).toEqual([]);
    expect(read(root, "src/b.ts")).toContain('from "./alpha"');
    expect(existsSync(join(root, "src/alpha.ts"))).toBe(true);
    expect(existsSync(join(root, "src/a.ts"))).toBe(false);
    expect(existsSync(join(root, "src/alpha.test.ts"))).toBe(true);
    expect(read(root, "src/alpha.test.ts")).toContain('"./alpha"');
    expect(existsSync(join(root, "src/gamma.d.mts"))).toBe(true);
    expect(read(root, "src/d.ts")).toContain("./gamma.mjs");
  });

  it("dosya adi: iceri aktaran ve hedef birlikte baska klasore tasininca yol yeni yerlere gore kurulur", async () => {
    const root = setup({
      "src/eski/hedef.ts": "export const x = 1;\n",
      "src/eski/kullanan.ts":
        'import { x } from "./hedef";\nimport { y } from "../sabit";\nexport const z = x + y;\n',
      "src/eski/alt/derin.ts": 'import { x } from "../hedef";\nexport const d = x;\n',
      "src/sabit.ts": "export const y = 2;\n",
      "src/disari.ts": 'import { z } from "./eski/kullanan";\nexport const w = z;\n',
    });
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      map: {
        symbols: {},
        files: {
          "src/eski/hedef.ts": "src/new/target.ts",
          "src/eski/kullanan.ts": "src/new/deep/user.ts",
          "src/eski/alt/derin.ts": "src/new/inner.ts",
        },
      },
    });
    expect(r.errors).toEqual([]);
    const user = read(root, "src/new/deep/user.ts");
    expect(user).toContain('from "../target"');
    expect(user).toContain('from "../../sabit"');
    expect(read(root, "src/new/inner.ts")).toContain('from "./target"');
    expect(read(root, "src/disari.ts")).toContain('from "./new/deep/user"');
  });

  it("keepMembers: uye adi kalir, ayni adli yerel cevrilir ve kisa yazim acilir", async () => {
    const root = setup({
      "src/a.ts": [
        "export interface Kayit { ad: string; ozet: string }",
        "export function kayitYap(ad: string, ozet: string): Kayit {",
        "  return { ad, ozet };",
        "}",
        "export function adOku(k: Kayit) {",
        "  const { ad } = k;",
        "  return ad + k.ad;",
        "}",
        "export const sabit: Kayit = { ad: 'x', ozet: 'y' };",
        "",
      ].join("\n"),
    });
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      map: { symbols: {}, files: {}, keepMembers: ["ad"] },
      words: { ad: "name", ozet: "summary" },
    });
    expect(r.errors).toEqual([]);
    const a = read(root, "src/a.ts");
    expect(a).toContain("export interface Kayit { ad: string; summary: string }");
    expect(a).toContain("kayitYap(name: string, summary: string): Kayit");
    expect(a).toMatch(/return { ad: name, summary(: summary)? };/);
    expect(a).toContain("const { ad: name } = k;");
    expect(a).toContain("return name + k.ad;");
    expect(a).toContain("{ ad: 'x', summary: 'y' }");
  });

  it(".d.mts kardesi olan .mjs uygulamasi da cevrilir", async () => {
    const root = setup(FILES);
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      map: { symbols: {}, files: {} },
      words: { ozetle: "summarize" },
    });
    expect(r.errors).toEqual([]);
    expect(read(root, "src/c.d.mts")).toContain("export function summarize(");
    expect(read(root, "src/c.mjs")).toContain("export function summarize(");
    expect(read(root, "src/d.ts")).toContain('import { summarize } from "./c.mjs";');
  });

  it("ayrilmis sozcuge cikan ad Value ekiyle yazilir", async () => {
    const root = setup({
      "src/a.ts": "export function f(yeni: string) {\n  const donus = yeni;\n  return donus;\n}\n",
    });
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      map: { symbols: {}, files: {} },
      words: { yeni: "new", donus: "return" },
    });
    expect(r.errors).toEqual([]);
    const a = read(root, "src/a.ts");
    expect(a).toContain("f(newValue: string)");
    expect(a).toContain("const returnValue = newValue;");
  });

  it("carpisma raporlanir ve hicbir sey yazilmaz", async () => {
    const root = setup({ "src/a.ts": "export const ozet = 1;\nexport const summary = 2;\n" });
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      map: { symbols: { ozet: "summary" }, files: {} },
    });
    expect(r.errors.join("\n")).toContain("çakışma");
    expect(read(root, "src/a.ts")).toContain("const ozet = 1");
  });

  it("dry-run yazmaz", async () => {
    const root = setup(FILES);
    const r = await renameSymbols({
      root: root,
      scope: ["src"],
      dryRun: true,
      map: { symbols: { ozet: "summary" }, files: { "src/a.ts": "src/alpha.ts" } },
    });
    expect(r.symbolsRenamed).toBeGreaterThan(0);
    expect(existsSync(join(root, "src/a.ts"))).toBe(true);
    expect(read(root, "src/a.ts")).toContain("function ozet(");
  });
});
