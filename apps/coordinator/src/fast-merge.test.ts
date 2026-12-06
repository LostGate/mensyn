// Onaylı birleşmeyi hızlandırma (2026-10-30): kontroller kart açılırken koşar, onayda kayıttan
// yararlanılır; düşen test bir kez yeniden denenir. Geçici depolarla uçtan uca (calisma.test.ts düzeni).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WorkError } from "./work";
import {
  FAILING_TITLE,
  FLAKY_PREFIX,
  open,
  precheck,
  submit,
  type CommandResult,
  type Environment,
} from "./work";
import {
  CORE_FILES,
  coreFiles,
  isCore,
  failingTests,
  packageJsonCore,
  readRecord,
} from "./check-record";
import { submitSummary } from "./approval-handler";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { windowsHide: true, cwd, encoding: "utf8" }).trim();

const CHECKS = ["npm run typecheck", "npm test"];

let root: string;
let mainDir: string;
let run: string[];
/** Komut → sıradaki sonuçlar (bitince "geçti"). */
let scenario: Map<string, CommandResult[]>;
let logs: string[];

function environment(): Environment {
  return {
    kok: root,
    rol: "calisan6",
    log: (s) => logs.push(s),
    komut: (command) => {
      run.push(command);
      return scenario.get(command)?.shift() ?? { ok: true, cikti: "geçti" };
    },
  };
}

function commit(cwd: string, file: string, content: string, message: string) {
  mkdirSync(join(cwd, file, ".."), { recursive: true });
  writeFileSync(join(cwd, file), content);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", message);
}

/** Kontrol komutları (kurulum hariç). */
const checkRuns = () => run.filter((k) => !k.startsWith("npm install"));

const VITEST_ERROR = (name: string, error: string) => `
 ❯ apps/x/a.test.ts (2 tests | 1 failed) 7ms
     × ${name} 4ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  apps/x/a.test.ts > grup > ${name}
${error}

Expected: "x"
Received: "1 sn"

 ❯ apps/x/a.test.ts:5:43
      3| describe("grup", () => {
      5|   it("${name}", () => expect(sureYaz(1000)).toBe("x"));
       |                                           ^

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  1 failed | 1 passed (2)
`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hizli-birlesme-"));
  mainDir = join(root, "projeler", "deneme");
  mkdirSync(mainDir, { recursive: true });
  git(mainDir, "init", "-q", "-b", "main");
  git(mainDir, "config", "user.name", "Test");
  git(mainDir, "config", "user.email", "test@example.com");
  git(mainDir, "config", "core.autocrlf", "false");
  writeFileSync(join(mainDir, ".calisma.json"), JSON.stringify({ kontroller: CHECKS }));
  writeFileSync(join(mainDir, ".gitignore"), "node_modules/\n");
  commit(mainDir, "a.txt", "bir\n", "Initial");
  git(mainDir, "add", ".");
  git(mainDir, "commit", "-q", "-m", "Add config");
  run = [];
  scenario = new Map();
  logs = [];
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Worktree aç, dalda bir commit, kart açılırken olduğu gibi ön kontrol. */
function openCard(topic = "is") {
  const { yol: path } = open(environment(), mainDir, topic, { kurulum: false });
  commit(path, `src/${topic}.ts`, "export const b = 1;\n", `Add ${topic}`);
  const ok = precheck(environment(), path);
  return { yol: path, ok };
}

describe("ön kontrol ve onaylı birleşme", () => {
  it("kart açılırken dal main üzerine kurulur, kayıt yoksa main'den beri etkilenenler koşar; geçtiği main ve dal commit'i kaydedilir", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    commit(mainDir, "c.txt", "main ilerledi\n", "Advance main");
    const ok = precheck(environment(), path);
    expect(checkRuns()).toEqual(["npm run typecheck", `npm test -- --changed ${ok.mainCommit}`]);
    expect(ok.mainCommit).toBe(git(mainDir, "rev-parse", "main"));
    expect(ok.commit).toBe(git(path, "rev-parse", "HEAD"));
    expect(git(path, "merge-base", "HEAD", "main")).toBe(ok.mainCommit); // güncel main üzerine kurulu
    const k = readRecord(path, ok.commit);
    expect(k).toMatchObject({ commit: ok.commit, main: ok.mainCommit, tur: "artimli" });
    expect(ok.kontrol.tur).toBe("artimli");
    // ana checkout'a dokunulmadı
    expect(git(mainDir, "log", "--format=%s", "-1")).toBe("Advance main");
  });

  it("main değişmedi ve dal aynı: onayda kontroller yeniden koşmadan birleşir", () => {
    const { yol: path, ok } = openCard();
    run = [];
    const r = submit(environment(), path, { onayli: ok.commit });
    expect(r.merged).toBe(true);
    expect(r.kontrol.tur).toBe("onceden");
    expect(checkRuns()).toEqual([]);
    expect(git(mainDir, "rev-parse", "main")).toBe(ok.commit);
  });

  it("main ilerledi: dal yeniden kurulur, typecheck tam, test yalnız değişenlerle ilgili (--changed)", () => {
    const { yol: path, ok } = openCard();
    commit(mainDir, "src/c.ts", "export const c = 1;\n", "Advance main");
    run = [];
    const r = submit(environment(), path, { onayli: ok.commit });
    expect(r.merged).toBe(true);
    expect(r.kontrol.tur).toBe("artimli");
    expect(checkRuns()).toEqual(["npm run typecheck", `npm test -- --changed ${ok.commit}`]);
    // artımlı geçiş de kaydedilir: aynı uç yeniden teslim edilse kontrol koşmaz
    expect(readRecord(path, git(mainDir, "rev-parse", "main"))?.tur).toBe("artimli");
  });

  it("main'de çekirdek dosya (package.json, lock, vitest ayarı, packages/shared) değiştiyse tam test", () => {
    for (const [i, file] of [
      "package.json",
      "packages/shared/src/x.ts",
      "vitest.config.mts",
    ].entries()) {
      const { yol: path, ok } = openCard(`is${i}`);
      commit(mainDir, file, `{"degisti": "${file}"}\n`, `Change ${file}`);
      run = [];
      const r = submit(environment(), path, { onayli: ok.commit, lockWaitMs: 0 });
      expect(r.kontrol.tur, file).toBe("tam");
      expect(checkRuns(), file).toEqual(CHECKS);
      expect(
        logs.some((l) => l.includes("A core file changed")),
        file,
      ).toBe(true);
    }
    // Üç tam kart + teslim akışı (gerçek git): tam takımda yük altında 60 sn'yi aşabiliyor (CI, 2026-12-04).
  }, 180_000);

  it("dal onaydan sonra değiştiyse kayıt kullanılmaz (onaylı akış zaten durdurur; düz teslim ilgili testleri koşar)", () => {
    const { yol: path, ok } = openCard();
    commit(path, "src/d.ts", "export const d = 1;\n", "Add d");
    run = [];
    expect(() => submit(environment(), path, { onayli: ok.commit })).toThrow(/unapproved commit/);
    expect(checkRuns()).toEqual([]);
    const r = submit(environment(), path);
    expect(r.kontrol.tur).toBe("artimli");
    expect(checkRuns()).toEqual(["npm run typecheck", `npm test -- --changed ${ok.commit}`]);
  });

  it("calisma teslim (Seviye 0) kayıt yoksa main tabanlı kontrol koşar; düşen kontrol birleştirmez", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    const main = git(mainDir, "rev-parse", "main");
    scenario.set("npm run typecheck", [{ ok: false, cikti: "error TS2322" }]);
    const e = (() => {
      try {
        submit(environment(), path);
      } catch (x) {
        return x as WorkError;
      }
    })();
    expect(e?.code).toBe(3);
    expect(checkRuns()).toEqual(["npm run typecheck"]); // derleme hatası yeniden denenmez
    expect(git(mainDir, "rev-parse", "main")).toBe(main);
    expect(readRecord(path, git(path, "rev-parse", "HEAD"))).toBeNull();
  });
});

describe("kararsız test", () => {
  /** Kayıt yok: test komutu main'den beri değişenlerle daraltılır. */
  const testCommand = () => `npm test -- --changed ${git(mainDir, "rev-parse", "main")}`;

  it("düşen test yalnız kendi dosyasıyla bir kez yeniden denenir; geçerse birleşir, kararsız diye yazılır", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    const tk = testCommand(); // birleşince main ilerler; komut önceki main'le kurulur
    scenario.set(tk, [
      { ok: false, cikti: VITEST_ERROR("ara sıra düşer", "AssertionError: expected 1 to be 2") },
    ]);
    const r = submit(environment(), path);
    expect(r.merged).toBe(true);
    expect(checkRuns()).toEqual(["npm run typecheck", tk, "npm test -- apps/x/a.test.ts"]);
    expect(r.kontrol.kararsiz).toEqual(["apps/x/a.test.ts > grup > ara sıra düşer"]);
    expect(logs).toContain(`${FLAKY_PREFIX}apps/x/a.test.ts > grup > ara sıra düşer`);
    const log = readFileSync(join(root, "veri", "logs", "kararsiz-testler.log"), "utf8");
    expect(log).toContain("deneme\tcalisan6/is\t");
    expect(log).toContain("apps/x/a.test.ts > grup > ara sıra düşer");
    // karta giden özet: kararsız satır kesilmeden başta
    const summary = submitSummary(`${"x".repeat(5000)}\n${logs.join("\n")}\n${"y".repeat(5000)}`);
    expect(summary.startsWith(`${FLAKY_PREFIX}apps/x/a.test.ts > grup > ara sıra düşer`)).toBe(
      true,
    );
  });

  it("ikinci denemede de düşerse birleşme durur; çıktının ve kart özetinin başında test adı ve ilk hata satırları", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    const main = git(mainDir, "rev-parse", "main");
    const error = VITEST_ERROR("hep düşer", "AssertionError: expected '1 sn' to be 'x'");
    scenario.set(testCommand(), [{ ok: false, cikti: `${"gürültü\n".repeat(3000)}${error}` }]);
    scenario.set("npm test -- apps/x/a.test.ts", [{ ok: false, cikti: error }]);
    let e: WorkError | undefined;
    try {
      submit(environment(), path);
    } catch (x) {
      e = x as WorkError;
    }
    expect(e?.code).toBe(3);
    expect(git(mainDir, "rev-parse", "main")).toBe(main);
    expect(e!.message).toContain(`${FAILING_TITLE} (1, also failed on retry):`);
    expect(e!.message).toContain("✗ apps/x/a.test.ts > grup > hep düşer");
    expect(e!.message).toContain("AssertionError: expected '1 sn' to be 'x'");
    // onay işleyicisi devrederken kısaltır; test adı yine görünür
    const summary = submitSummary(`${"x".repeat(10_000)}\n${e!.message}`);
    expect(summary.startsWith(FAILING_TITLE)).toBe(true);
    expect(summary).toContain("✗ apps/x/a.test.ts > grup > hep düşer");
    expect(summary).toContain("    AssertionError: expected '1 sn' to be 'x'");
    expect(existsSync(join(root, "veri", "logs", "kararsiz-testler.log"))).toBe(false);
  });

  it("vitest işçisi çöktüyse (test adı yok) aynı komut bir kez yeniden denenir", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    const tk = testCommand();
    scenario.set(tk, [
      {
        ok: false,
        cikti: "Error: [vitest-pool]: Worker exited unexpectedly\n Test Files  80 passed",
      },
    ]);
    const r = submit(environment(), path);
    expect(r.merged).toBe(true);
    expect(checkRuns()).toEqual(["npm run typecheck", tk, tk]);
    expect(r.kontrol.kararsiz).toEqual(["(vitest worker crashed)"]);
  });

  it("işçi iki kez çökerse birleşmez", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    const crash = { ok: false, cikti: "Error: Worker exited unexpectedly" };
    scenario.set(testCommand(), [crash, crash]);
    expect(() => submit(environment(), path)).toThrow(/Check failed \(npm test -- --changed /);
  });
});

describe("test çıktısı ve çekirdek listesi", () => {
  it("vitest çıktısından düşen test adlarını ve ilk hata satırlarını çıkarır (dosya düzeyi hata dahil)", () => {
    const output = `${VITEST_ERROR("düşer", "AssertionError: expected 1 to be 2")}
 FAIL  apps/y/b.test.ts [ apps/y/b.test.ts ]
Error: Cannot find module './yok'
`;
    expect(failingTests(output)).toEqual([
      {
        dosya: "apps/x/a.test.ts",
        ad: "apps/x/a.test.ts > grup > düşer",
        hata: [
          "AssertionError: expected 1 to be 2",
          'Expected: "x"',
          'Received: "1 sn"',
          "❯ apps/x/a.test.ts:5:43",
        ],
      },
      {
        dosya: "apps/y/b.test.ts",
        ad: "apps/y/b.test.ts",
        hata: ["Error: Cannot find module './yok'"],
      },
    ]);
    expect(failingTests("Test Files  3 passed")).toEqual([]);
  });

  it("vitest proje etiketli FAIL satırını da okur (|sirali| …)", () => {
    const output = ` FAIL  |sirali| packages/nazik/nazik.test.ts > grup > düşer
AssertionError: expected 1 to be 2
`;
    expect(failingTests(output)).toEqual([
      {
        dosya: "packages/nazik/nazik.test.ts",
        ad: "packages/nazik/nazik.test.ts > grup > düşer",
        hata: ["AssertionError: expected 1 to be 2"],
      },
    ]);
  });

  it("çekirdek listesi kodda açık: bağımlılık, test ayarı ve ortak paketler; sıradan kaynak değil", () => {
    expect(CORE_FILES).toEqual(
      expect.arrayContaining([
        "package.json",
        "package-lock.json",
        "vitest.config.mts",
        "packages/shared/",
      ]),
    );
    for (const f of [
      "package.json",
      "package-lock.json",
      "vitest.config.mts",
      "packages/shared/src/index.ts",
      "scripts/test-slot.mjs",
      ".calisma.json",
    ])
      expect(isCore(f), f).toBe(true);
    for (const f of [
      "apps/coordinator/src/calisma.ts",
      "packages/db/src/onay.ts",
      "scripts/baska.mjs",
      // 2026-12-05: belge, istem ve test dosyaları tam takımı tetiklemez
      "packages/prompts/playbooks/coordination.md",
      "packages/prompts/src/index.ts",
      "packages/prompts/src/index.test.ts",
      "packages/shared/src/beyin-ag.test.ts",
      "packages/shared/README.md",
      // alt paket package.json'u içeriğe göre (coreFiles)
      "apps/web/package.json",
    ])
      expect(isCore(f), f).toBe(false);
  });

  it("alt paket package.json'u yalnız bağımlılık/çözümleme alanı değişince çekirdek", () => {
    const pkg = (o: object) => JSON.stringify({ name: "x", version: "1.0.0", ...o });
    expect(packageJsonCore(pkg({ scripts: { a: "1" } }), pkg({ scripts: { a: "2" } }))).toBe(false);
    expect(packageJsonCore(pkg({}), pkg({ version: "1.0.1" }))).toBe(false);
    expect(packageJsonCore(pkg({}), pkg({ dependencies: { y: "^1" } }))).toBe(true);
    expect(
      packageJsonCore(pkg({ devDependencies: { y: "^1" } }), pkg({ devDependencies: { y: "^2" } })),
    ).toBe(true);
    expect(packageJsonCore(pkg({}), pkg({ exports: { ".": "./src/index.ts" } }))).toBe(true);
    expect(packageJsonCore(null, pkg({}))).toBe(true); // yeni paket
    expect(packageJsonCore(pkg({}), "{bozuk")).toBe(true);
  });

  it("coreFiles: alt paket package.json'u git'teki iki sürümüne bakılarak ayrılır", () => {
    const dir = mkdtempSync(join(tmpdir(), "cekirdek-"));
    try {
      const g = (...a: string[]) =>
        execFileSync("git", a, { cwd: dir, windowsHide: true, encoding: "utf8" }).trim();
      g("init", "-q", "-b", "main");
      g("config", "user.name", "Test");
      g("config", "user.email", "test@example.com");
      mkdirSync(join(dir, "apps", "web"), { recursive: true });
      const write = (o: object) =>
        writeFileSync(join(dir, "apps", "web", "package.json"), JSON.stringify(o));
      write({ name: "web", scripts: { dev: "a" } });
      writeFileSync(join(dir, "package.json"), "{}");
      g("add", ".");
      g("commit", "-q", "-m", "init");
      const base = g("rev-parse", "HEAD");
      write({ name: "web", scripts: { dev: "b" } });
      g("commit", "-qam", "Change script");
      const scriptOnly = g("rev-parse", "HEAD");
      write({ name: "web", scripts: { dev: "b" }, dependencies: { y: "^1" } });
      g("commit", "-qam", "Add dependency");
      const withDep = g("rev-parse", "HEAD");
      const changed = ["apps/web/package.json", "packages/prompts/playbooks/x.md"];
      expect(coreFiles(dir, changed, base, scriptOnly)).toEqual([]);
      expect(coreFiles(dir, changed, base, withDep)).toEqual(["apps/web/package.json"]);
      expect(coreFiles(dir, ["package.json"], base, scriptOnly)).toEqual(["package.json"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
