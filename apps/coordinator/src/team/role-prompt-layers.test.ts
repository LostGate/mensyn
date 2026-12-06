import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { teamRoleList } from "@workspace/shared";
import { repoRoot } from "../env";
import { layeredTeamRuleFile, rolePrompt } from "./terminals";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function write(p: string, text: string) {
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, text);
}

describe("rol istemi: dosya başına katmanlı kurallar (Mensyn Aşama 1)", () => {
  it("kullanıcının ortak kuralı kazanır; kullanıcıda olmayan rol dosyası çekirdekten gelir", () => {
    const root = mkdtempSync(join(tmpdir(), "rol-katman-"));
    roots.push(root);
    write(join(root, "data", "knowledge", "rules", "team", "common.md"), "KULLANICI ORTAK KURALI");
    const worker = teamRoleList().find((r) => r.id === "calisan1")!;
    const text = rolePrompt(worker, root);
    expect(text).toContain("KULLANICI ORTAK KURALI");
    // Eskiden beyinde rol dosyası yoksa readFileSync hata verirdi; şimdi çekirdek varsayılanı.
    expect(layeredTeamRuleFile(root, "calisan.md")).toBe(
      resolve(repoRoot, "packages", "prompts", "team", "worker.md"),
    );
  });

  it("extensions/overrides kullanıcı verisinin altında, çekirdeğin üstünde", () => {
    const root = mkdtempSync(join(tmpdir(), "rol-katman-"));
    roots.push(root);
    mkdirSync(join(root, "data"));
    write(join(root, "extensions", "overrides", "team", "worker.md"), "EZME");
    expect(layeredTeamRuleFile(root, "calisan.md")).toBe(
      join(root, "extensions", "overrides", "team", "worker.md"),
    );
    write(join(root, "data", "knowledge", "rules", "team", "worker.md"), "KULLANICI");
    expect(layeredTeamRuleFile(root, "calisan.md")).toBe(
      join(root, "data", "knowledge", "rules", "team", "worker.md"),
    );
  });
});
