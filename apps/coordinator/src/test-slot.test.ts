// `npm test` (scripts/test-slot.mjs): konsolları öldüren test ayrı koşuda; yalnız işçi çökmesinde bir
// kez yeniden denenir (2026-10-20: node-pty yerel çökmesi teslim testini düşürüyordu).
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const SLOT = join(import.meta.dirname, "..", "..", "..", "scripts", "test-slot.mjs");
const ISOLATED = "apps/coordinator/src/team/console-detach.test.ts";

describe("test yuvası yalıtma", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-test-yalitma-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  /** Sahte vitest: argümanları kaydeder; yalıtılmış koşuda `davranis` sırasıyla davranır. */
  function run(
    behaviors: string[],
    ek: Record<string, string> = {},
    args: string[] = [],
    cwd?: string,
  ) {
    const record = join(tmp, `kayit-${Math.random().toString(36).slice(2)}.txt`);
    const counter = `${record}.n`;
    const fake = join(tmp, "sahte-vitest.cjs");
    writeFileSync(
      fake,
      String.raw`const f=require("fs"),[k,s,d]=[process.env.K,process.env.S,JSON.parse(process.env.D)];
f.appendFileSync(k,process.argv.slice(2).join(" ")+"\n");
if(!process.argv.includes("--exclude")){const n=f.existsSync(s)?Number(f.readFileSync(s,"utf8")):0;f.writeFileSync(s,String(n+1));
const b=d[n]||"gec";if(b==="cok"){console.error("Error: Worker exited unexpectedly");process.exit(1)}if(b==="hata")process.exit(1)}`,
    );
    const r = spawnSync(process.execPath, [SLOT, ...args], {
      ...(cwd ? { cwd } : {}),
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        TEST_SLOT: "0",
        TEST_SLOT_VITEST: fake,
        K: record,
        S: counter,
        D: JSON.stringify(behaviors),
        ...ek,
      },
    });
    return {
      kod: r.status,
      err: r.stderr,
      calls: readFileSync(record, "utf8").trim().split("\n"),
    };
  }

  it("tam koşu: yalıtılmış dosya ana koşudan çıkarılır, ayrı koşulur", () => {
    const r = run(["gec"]);
    expect(r.kod).toBe(0);
    expect(r.calls).toEqual([`run --exclude ${ISOLATED}`, `run ${ISOLATED}`]);
  });

  it("işçi çökmesinde bir kez yeniden dener ve günlüğe yazar", () => {
    const r = run(["cok", "gec"]);
    expect(r.kod).toBe(0);
    expect(r.calls).toHaveLength(3);
    expect(r.err).toMatch(/işçisi çöktü.*yeniden deneniyor/);
  });

  it("teslim kontrolü: tam koşu yalnız genel; artımlı koşu uçtan uca projeyi de (sıralı grup hiç)", () => {
    const full = run(["gec"], { LAND_CHECK: "1" });
    expect(full.kod).toBe(0);
    expect(full.calls).toEqual(["run --project genel"]);
    const incremental = run(["hata"], { LAND_CHECK: "1" }, ["--changed", "abc"]);
    expect(incremental.kod).toBe(1);
    // artımlı: yavaş uçtan uca testlerin değişene dayananları da (uctan-uca projesi)
    expect(incremental.calls).toEqual(["run --project genel --project uctan-uca --changed abc"]);
  });

  it("artımlı teslim koşusunda değişen istem .md'si okuyan modüllerin testlerini de koşar (related)", () => {
    const repo = mkdtempSync(join(tmpdir(), "ws-test-related-"));
    try {
      const g = (...a: string[]) => execFileSync("git", a, { cwd: repo, windowsHide: true });
      g("init", "-q", "-b", "main");
      g("config", "user.name", "Test");
      g("config", "user.email", "test@example.com");
      mkdirSync(join(repo, "packages", "prompts", "playbooks"), { recursive: true });
      writeFileSync(join(repo, "packages", "prompts", "playbooks", "code.md"), "a\n");
      g("add", ".");
      g("commit", "-q", "-m", "init");
      writeFileSync(join(repo, "packages", "prompts", "playbooks", "code.md"), "b\n");
      const r = run(["gec"], { LAND_CHECK: "1" }, ["--changed", "HEAD"], repo);
      expect(r.kod).toBe(0);
      expect(r.calls).toHaveLength(1);
      expect(r.calls[0]).toMatch(
        /^related packages\/prompts\/playbooks\/code\.md packages\/prompts\/src\/index\.ts .* --run --project genel --project uctan-uca$/,
      );
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it("gerçek test hatası ve ikinci çökme yeniden denenmez, başarısız döner", () => {
    const error = run(["hata"]);
    expect(error.kod).toBe(1);
    expect(error.calls).toHaveLength(2);
    const two = run(["cok", "cok"]);
    expect(two.kod).toBe(1);
    expect(two.calls).toHaveLength(3);
  });
});
