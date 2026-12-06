import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SEED_STATE_FILE, seedSync } from "./seed-sync";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function write(p: string, text: string) {
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, text);
}

/** Çekirdek tohumu (`packages/prompts`) ve kullanıcı kural klasörü (`data/knowledge/rules`). */
function setup() {
  const root = mkdtempSync(join(tmpdir(), "tohum-"));
  roots.push(root);
  const seed = join(root, "system", "packages", "prompts");
  const rules = join(root, "data", "knowledge", "rules");
  write(join(seed, "team", "common.md"), "ortak v1");
  write(join(seed, "playbooks", "code.md"), "kod v1");
  // Taşınmış (İngilizce) düzen: alt klasörler yeni adlarla var.
  mkdirSync(join(rules, "team"), { recursive: true });
  mkdirSync(join(rules, "playbooks"), { recursive: true });
  return { seed, rules };
}

describe("seedSync (conffile kuralı)", () => {
  it("eksikleri kopyalar ve özet yazar", () => {
    const { seed, rules } = setup();
    const r = seedSync(seed, rules);
    expect(r.copied).toEqual([
      join(rules, "team", "common.md"),
      join(rules, "playbooks", "code.md"),
    ]);
    expect(readFileSync(join(rules, "playbooks", "code.md"), "utf8")).toBe("kod v1");
    expect(existsSync(join(rules, SEED_STATE_FILE))).toBe(true);
  });

  it("değiştirilmemiş kopya yeni çekirdek sürümüne yükselir, değiştirilmiş korunur", () => {
    const { seed, rules } = setup();
    seedSync(seed, rules);
    writeFileSync(join(rules, "team", "common.md"), "ortak: kullanıcının eki");
    writeFileSync(join(seed, "team", "common.md"), "ortak v2");
    writeFileSync(join(seed, "playbooks", "code.md"), "kod v2");
    const r = seedSync(seed, rules);
    expect(r.updated).toEqual([join(rules, "playbooks", "code.md")]);
    expect(r.kept).toEqual([join(rules, "team", "common.md")]);
    expect(readFileSync(join(rules, "playbooks", "code.md"), "utf8")).toBe("kod v2");
    expect(readFileSync(join(rules, "team", "common.md"), "utf8")).toBe("ortak: kullanıcının eki");
  });

  it("özet kaydı olmayan ve farklı dosya kullanıcının sayılır (eski kurulum)", () => {
    const { seed, rules } = setup();
    write(join(rules, "playbooks", "code.md"), "elle yazılmış");
    const r = seedSync(seed, rules);
    expect(r.kept).toEqual([join(rules, "playbooks", "code.md")]);
    expect(readFileSync(join(rules, "playbooks", "code.md"), "utf8")).toBe("elle yazılmış");
  });

  it("onlyMissing: var olan dosyaya hiç dokunmaz", () => {
    const { seed, rules } = setup();
    seedSync(seed, rules);
    writeFileSync(join(seed, "playbooks", "code.md"), "kod v2");
    const r = seedSync(seed, rules, { onlyMissing: true });
    expect(r.updated).toEqual([]);
    expect(readFileSync(join(rules, "playbooks", "code.md"), "utf8")).toBe("kod v1");
  });

  it("kullanıcıdaki eski adlı dosya (ekip/ortak.md) bulunur, yanına yeni ad yazılmaz", () => {
    const { seed, rules } = setup();
    rmSync(join(rules, "team"), { recursive: true });
    write(join(rules, "ekip", "ortak.md"), "eski adlı");
    seedSync(seed, rules);
    expect(existsSync(join(rules, "team", "common.md"))).toBe(false);
    expect(readFileSync(join(rules, "ekip", "ortak.md"), "utf8")).toBe("eski adlı");
  });
});
