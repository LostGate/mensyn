// Teslimde tam test sayısı (2026-12-03): vitest özeti ayrıştırılır, yeniden denemeyle birleşir,
// kontrol kaydına ve teslim çıktısına ("Tam test: …") yazılır; sayı için ikinci tam koşu gerekmez.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { open, precheck, submit, testLine, type CommandResult, type Environment } from "./work";
import {
  readRecord,
  extractTestSummary,
  mergeTestSummary,
  collectTestSummary,
  testCountsText,
} from "./check-record";

const SUMMARY = (file: string, tests: string) => `
 ✓ apps/x/a.test.ts (2 tests) 7ms

 Test Files  ${file}
      Tests  ${tests}
   Start at  00:53:04
   Duration  332ms
`;

describe("vitest özeti ayrıştırma", () => {
  it("geçen/düşen/atlanan ve dosya sayısı; ANSI renkleri temizlenir", () => {
    const colored = `\u001b[2m Test Files \u001b[22m \u001b[1m\u001b[31m1 failed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[1m\u001b[32m79 passed\u001b[39m\u001b[22m\u001b[90m (80)\u001b[39m
\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[31m2 failed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[1m\u001b[32m703 passed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[33m2 skipped\u001b[39m\u001b[2m | \u001b[22m\u001b[90m1 todo\u001b[39m\u001b[90m (708)\u001b[39m`;
    expect(extractTestSummary(colored)).toEqual({
      gecen: 703,
      dusen: 2,
      atlanan: 3,
      kararsiz: 0,
      dosya: 80,
    });
  });

  it("expected fail geçen sayılır; birden çok koşunun özeti toplanır", () => {
    const two =
      SUMMARY("80 passed (80)", "700 passed | 1 expected fail (701)") +
      SUMMARY("2 passed (2)", "9 passed (9)");
    expect(extractTestSummary(two)).toEqual({
      gecen: 710,
      dusen: 0,
      atlanan: 0,
      kararsiz: 0,
      dosya: 82,
    });
  });

  it("özet yoksa null; metinde 'özet yok'", () => {
    expect(extractTestSummary("geçti")).toBeNull();
    expect(
      extractTestSummary("Error: Worker exited unexpectedly\n Test Files  80 passed"),
    ).toBeNull();
    expect(testCountsText(null)).toBe("no summary");
    expect(testCountsText(undefined)).toBe("no summary");
  });

  it("yeniden deneme (yalnız düşen dosyalar): geçen = ilk koşuda geçenler + yeniden denemede geçen düşenler", () => {
    const first = extractTestSummary(
      SUMMARY("1 failed | 79 passed (80)", "2 failed | 703 passed | 2 skipped (707)"),
    );
    // İkinci koşu düşen dosyanın tamamını koşar: geçen 12'nin 10'u ilk koşuda da geçmişti.
    const repeat = extractTestSummary(SUMMARY("1 passed (1)", "12 passed (12)"));
    expect(mergeTestSummary(first, repeat, false, 2)).toEqual({
      gecen: 705,
      dusen: 0,
      atlanan: 2,
      kararsiz: 2,
      dosya: 80,
    });
    expect(testCountsText(mergeTestSummary(first, repeat, false, 2))).toBe(
      "705 passed · 0 failed · 2 flaky · 2 skipped",
    );
  });

  it("işçi çöktüyse ikinci (tam) koşunun sayıları alınır; ilk özet yoksa null", () => {
    const repeat = extractTestSummary(SUMMARY("80 passed (80)", "707 passed (707)"));
    expect(mergeTestSummary(null, repeat, true, 1)).toMatchObject({ gecen: 707, kararsiz: 1 });
    expect(mergeTestSummary(null, repeat, false, 1)).toBeNull();
  });

  it("toplama: özeti olmayan bir koşu toplamı bilinmez yapar", () => {
    const a = extractTestSummary(SUMMARY("1 passed (1)", "3 passed (3)"));
    expect(collectTestSummary(undefined, a)).toEqual(a);
    expect(collectTestSummary(a, null)).toBeNull();
    expect(collectTestSummary(a, a)).toMatchObject({ gecen: 6, dosya: 2 });
  });
});

// ── teslim akışı (geçici depo; hizli-birlesme.test.ts düzeni) ────────────────

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { windowsHide: true, cwd, encoding: "utf8" }).trim();

let root: string;
let mainDir: string;
let scenario: Map<string, CommandResult[]>;
let logs: string[];

function environment(): Environment {
  return {
    kok: root,
    rol: "calisan2",
    log: (s) => logs.push(s),
    komut: (command) => scenario.get(command)?.shift() ?? { ok: true, cikti: "geçti" },
  };
}

function commit(cwd: string, file: string, content: string, message: string) {
  mkdirSync(join(cwd, file, ".."), { recursive: true });
  writeFileSync(join(cwd, file), content);
  git(cwd, "add", file);
  git(cwd, "commit", "-q", "-m", message);
}

const FAIL = (name: string) => `
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  apps/x/a.test.ts > grup > ${name}
AssertionError: expected 1 to be 2
${SUMMARY("1 failed | 79 passed (80)", "1 failed | 703 passed (704)")}`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "teslim-test-sayisi-"));
  mainDir = join(root, "projeler", "deneme");
  mkdirSync(mainDir, { recursive: true });
  git(mainDir, "init", "-q", "-b", "main");
  git(mainDir, "config", "user.name", "Test");
  git(mainDir, "config", "user.email", "test@example.com");
  git(mainDir, "config", "core.autocrlf", "false");
  writeFileSync(
    join(mainDir, ".calisma.json"),
    JSON.stringify({ kontroller: ["npm run typecheck", "npm test"] }),
  );
  writeFileSync(join(mainDir, ".gitignore"), "node_modules/\n");
  commit(mainDir, "a.txt", "bir\n", "Initial");
  git(mainDir, "add", ".");
  git(mainDir, "commit", "-q", "-m", "Add config");
  scenario = new Map();
  logs = [];
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("teslim çıktısında test sayısı", () => {
  it("tam test: yeniden denemeyle birleşen sayı çıktıya ve kontrol kaydına yazılır", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "package.json", '{"name":"x"}\n', "Change package.json"); // çekirdek → tam
    scenario.set("npm test", [{ ok: false, cikti: FAIL("ara sıra düşer") }]);
    scenario.set("npm test -- apps/x/a.test.ts", [
      { ok: true, cikti: SUMMARY("1 passed (1)", "5 passed (5)") },
    ]);
    const r = submit(environment(), path);
    expect(r.merged).toBe(true);
    expect(r.kontrol.tur).toBe("tam");
    expect(logs).toContain("Full tests: 704 passed · 0 failed · 1 flaky");
    const record = readRecord(path, git(mainDir, "rev-parse", "main"));
    expect(record?.test).toEqual({ gecen: 704, dusen: 0, atlanan: 0, kararsiz: 1, dosya: 80 });
  });

  it("özet bulunamazsa sayı yerine 'özet yok'", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "package.json", '{"name":"x"}\n', "Change package.json");
    const r = submit(environment(), path);
    expect(r.kontrol.test).toBeNull();
    expect(logs).toContain("Full tests: no summary");
  });

  it("artımlı koşuda tür yazılır", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    scenario.set(`npm test -- --changed ${git(mainDir, "rev-parse", "main")}`, [
      { ok: true, cikti: SUMMARY("2 passed (2)", "14 passed (14)") },
    ]);
    const r = submit(environment(), path);
    expect(r.kontrol.tur).toBe("artimli");
    expect(logs).toContain(
      "Tests (incremental, related tests only): 14 passed · 0 failed · 0 flaky",
    );
  });

  it("önceden geçmiş commit: kayıttaki sayı ve türü yazılır", () => {
    const { yol: path } = open(environment(), mainDir, "is", { kurulum: false });
    commit(path, "src/b.ts", "export const b = 1;\n", "Add b");
    scenario.set(`npm test -- --changed ${git(mainDir, "rev-parse", "main")}`, [
      { ok: true, cikti: SUMMARY("2 passed (2)", "14 passed (14)") },
    ]);
    const ok = precheck(environment(), path);
    logs = [];
    const r = submit(environment(), path, { onayli: ok.commit });
    expect(r.kontrol.tur).toBe("onceden");
    expect(logs).toContain(
      `Tests (from the earlier record, incremental, ${ok.commit.slice(0, 7)}): 14 passed · 0 failed · 0 flaky`,
    );
  });

  it("eski kayıtta sayı yoksa 'özet yok'; test komutu yoksa satır yok", () => {
    const record = {
      commit: "abcdef1234",
      main: "m",
      dal: "d",
      komutlar: ["npm test"],
      tur: "tam" as const,
      zaman: "",
      sureMs: 0,
      kararsiz: [],
    };
    expect(testLine({ tur: "onceden", kararsiz: [], sureMs: 0, kayit: record })).toBe(
      "Tests (from the earlier record, full, abcdef1): no summary",
    );
    expect(testLine({ tur: "yok", kararsiz: [], sureMs: 0 })).toBeNull();
    expect(testLine({ tur: "tam", kararsiz: [], sureMs: 0 })).toBeNull();
  });
});
