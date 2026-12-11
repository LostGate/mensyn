// Büro dönüşümü depodaki güncel kaynakla eşleşiyor mu ve sonuç istemleri kod/git dilinden arınmış mı.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { renderPrompt } from "../../../packages/prompts/src/index.ts";
import { teamPromptValues } from "../../../packages/shared/src/team-paths.ts";
import { scan, cleanText } from "../clean.mjs";
import { RULES, officePromptFiles, applyOffice } from "./convert.mjs";

const repo = resolve(import.meta.dirname, "../../..");
const tmp = mkdtempSync(join(tmpdir(), "ws-buro-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// Kopya: dönüşümün dokunduğu dosyalar + istem klasörü.
for (const path of new Set(RULES.map((k) => k.dosya)))
  cpSync(join(repo, path), join(tmp, path), { recursive: true });
cpSync(join(repo, "packages", "prompts"), join(tmp, "packages", "prompts"), { recursive: true });
const written = [];
applyOffice(tmp, (target, source) => {
  mkdirSync(dirname(join(tmp, target)), { recursive: true });
  cpSync(source, join(tmp, target));
  written.push(target);
});
const read = (path) => readFileSync(join(tmp, path), "utf8");

// Büro kullanıcısına görünmemesi gereken kod/git/sistem dili (kişi adları ayrıca yayın taramasında).
const FORBIDDEN = /\b(git|worktree|commit|calisma (ac|teslim)|onay ac|rebase|deploy|push)\b/i;

describe("büro sürümü dönüşümü", () => {
  it("ekip iki asistan; eski uzman adları yok", () => {
    const team = read("packages/shared/src/team.ts");
    expect(read("packages/shared/src/kurulum.ts")).toContain(
      "export const DEFAULT_WORKER_COUNT = 2;",
    );
    expect(read("packages/shared/src/kurulum.ts")).toContain(
      'return lang === "en" ? `Assistant ${n}` : `Asistan ${n}`;',
    );
    expect(team).toMatch(/OLD_ROLES: Readonly<Record<string, string>> = \{\};/);
  });

  it("istemler büro ve genel işe göre: excel, rapor, genel, betik iş türü; kod/git dili yok", () => {
    expect(readdirSync(join(tmp, "packages/prompts/playbooks")).sort()).toEqual([
      "betik.md",
      "excel.md",
      "genel.md",
      "rapor.md",
    ]);
    expect(written.length).toBe(officePromptFiles().length);
    for (const h of written) {
      const text = read(h);
      expect(text, h).not.toMatch(FORBIDDEN);
      expect(scan(cleanText(text), h), h).toEqual([]);
    }
  });

  it("ekip istemleri yer tutucularla eksiksiz işlenir; rapor klasörü, kopya kuralı ve şablon dizini var", () => {
    const values = {
      ...teamPromptValues("D:\\Buro"),
      isTurleri: "D:\\Buro\\sistem\\packages\\prompts\\is-turleri",
    };
    const common = read("packages/prompts/team/common.md");
    for (const role of ["coordinator", "worker"]) {
      const text = renderPrompt(`${common}\n${read(`packages/prompts/team/${role}.md`)}`, values);
      expect(text).not.toContain("{{");
      expect(text).toContain("D:\\Buro\\Raporlar");
      expect(text).toContain("D:\\Buro\\veri\\referanslar\\sablonlar\\INDEX.md");
    }
    expect(common).toMatch(/Kaynak dosyaya asla dokunma/);
    expect(common).toMatch(/formül/i);
    expect(common).toMatch(/NASIL\.md/);
  });

  it("asistanlar genel amaçlı; silme, para, gönderim ve kurulumda önce sorar", () => {
    const common = read("packages/prompts/team/common.md");
    expect(common).toMatch(/kişisel işleri/);
    expect(common).toMatch(/Önce sor, sonra yap/);
    for (const k of [/silme/i, /para harcama/i, /dışarıya gönderim/i, /kurma/i])
      expect(common).toMatch(k);
    expect(read("packages/prompts/team/worker.md")).not.toMatch(/Başka skill yok/);
  });
});
