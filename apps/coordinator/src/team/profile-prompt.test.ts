// Ali profili ve geçici klasör yolu istemlere TEK kaynaktan (teamPaths) gelir (2026-10-08).
// Uçtan uca: yol fonksiyonu → rol istemi → terminal sunucusunun diske yazdığı istem dosyası,
// ve koordinatör sohbet istemi (sohbet.md).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loadPrompt, renderPrompt } from "@workspace/prompts";
import { teamRoleList, teamPaths, teamPromptValues } from "@workspace/shared";
import { writeRoleFiles, rolePrompt, workspaceRoot } from "./terminals";

const ROOT = "D:\\Deneme\\Kok\\";

describe("profil ve geçici klasör yolu", () => {
  it("teamPaths kökten türetilir, sondaki ayraç tekrar etmez", () => {
    // Diskte olmayan kök: taşıma öncesi düzen, eski adlar.
    expect(teamPaths(ROOT)).toEqual({
      profile: "D:\\Deneme\\Kok\\veri\\owner-profile.md",
      scratch: "D:\\Deneme\\Kok\\veri\\gecici",
      references: "D:\\Deneme\\Kok\\veri\\referanslar",
      reports: "D:\\Deneme\\Kok\\Raporlar",
      brain: "D:\\Deneme\\Kok\\veri\\beyin",
    });
    // `<kök>\data` olan kök: taşınmış düzen (dil geçişi, 2026-12-03), yeni adlar. Gerçek
    // C:\Workspace yerine geçici kök: beklenti makinenin o anki düzenine bağlı kalmasın.
    const root = mkdtempSync(join(tmpdir(), "profil-duzen-"));
    try {
      mkdirSync(join(root, "data"));
      expect(teamPromptValues(`${root}\\`)).toEqual({
        profil: `${root}\\data\\owner-profile.md`,
        gecici: `${root}\\data\\temp`,
        referanslar: `${root}\\data\\references`,
        raporlar: `${root}\\Raporlar`,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("her rolün istemi profil yolunu, öz değerlendirmeyi ve risk seviyelerini taşır", () => {
    const { profile, scratch } = teamPaths(ROOT);
    for (const r of teamRoleList()) {
      const text = rolePrompt(r, ROOT);
      expect(text).not.toContain("{{");
      expect(text).toContain(profile);
      expect(text).toContain(scratch);
      expect(text).toContain("self-review");
      expect(text).toContain("Level 0");
      expect(text).toContain("Level 2");
    }
    // Onay kartı akışı her rolde approval-card.md'ye bağlanır; komut o dosyada, bin'de durur.
    for (const r of teamRoleList()) expect(rolePrompt(r, ROOT)).toContain("approval-card.md");
    expect(
      readFileSync(
        resolve(
          import.meta.dirname,
          "..",
          "..",
          "..",
          "..",
          "packages",
          "prompts",
          "playbooks",
          "approval-card.md",
        ),
        "utf8",
      ),
    ).toContain("approval open --title");
    const bin = resolve(import.meta.dirname, "..", "..", "bin");
    expect(existsSync(join(bin, process.platform === "win32" ? "onay.cmd" : "onay"))).toBe(true);
    const k = rolePrompt(
      teamRoleList().find((r) => r.id === "koordinator")!,
      ROOT,
    );
    // Ayrıntı (kart yönetimi, fikir → teklif) yalnız gerektiğinde okunan coordination.md'de.
    expect(k).toContain("coordination.md");
    const ko = readFileSync(
      resolve(
        import.meta.dirname,
        "..",
        "..",
        "..",
        "..",
        "packages",
        "prompts",
        "playbooks",
        "coordination.md",
      ),
      "utf8",
    );
    expect(ko).toContain("approval read");
    expect(ko).toContain("Idea → proposal package");
    expect(ko).toContain("2–3 approaches");
  });

  // Referanslara yalnız Ali'nin dış örnekleri girer; ekibin onaylanan işi girmez (2026-10-20).
  it("istemlerde ve onay mesajlarında 'beğeni = referans' kuralı yok", () => {
    for (const r of teamRoleList()) {
      const text = rolePrompt(r, ROOT);
      expect(text).not.toContain("Beğeni = referans");
      expect(text).toContain("gave from outside");
    }
    const code = readFileSync(join(import.meta.dirname, "..", "approval-handler.ts"), "utf8");
    expect(code).not.toContain("referans olarak kaydet");
  });

  it("terminal sunucusunun yazdığı istem dosyası aynı yolu içerir", () => {
    const dir = mkdtempSync(join(tmpdir(), "profil-istem-"));
    const old = process.env.WORKSPACE_ROOT;
    process.env.WORKSPACE_ROOT = ROOT;
    try {
      expect(workspaceRoot()).toBe(ROOT);
      const role = teamRoleList().find((r) => r.id === "calisan1")!;
      const { prompt } = writeRoleFiles(dir, role);
      const written = readFileSync(prompt, "utf8");
      expect(written).toContain(teamPaths(ROOT).profile);
      expect(written).not.toContain("{{profil}}");
    } finally {
      if (old === undefined) delete process.env.WORKSPACE_ROOT;
      else process.env.WORKSPACE_ROOT = old;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("koordinatör sohbet istemi (sohbet.md) aynı değerlerle doldurulur", () => {
    const text = renderPrompt(loadPrompt("chat"), {
      calisma_koku: ROOT,
      sistem_deposu: `${ROOT}sistem`,
      ...teamPromptValues(ROOT),
    });
    expect(text).not.toContain("{{");
    expect(text).toContain(teamPaths(ROOT).profile);
    expect(text).toContain("Idea → proposal package");
  });

  // Canlı kurulumda profil dosyası gerçekten orada mı (geliştirici makinesi; CI'da atlanır).
  const live = teamPaths(process.env.WORKSPACE_ROOT || "C:\\Workspace").profile;
  it.skipIf(!existsSync(live))("canlı profil dosyası tek kaynaktaki yolda", () => {
    // İçerik kişiye bağlı: yalnız dolu bir Markdown profili olduğuna bakılır.
    expect(readFileSync(live, "utf8")).toMatch(/^# \S/m);
  });
});
