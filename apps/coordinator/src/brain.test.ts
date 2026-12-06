import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { terminalRoleList } from "@workspace/shared";
import { saveBrain, setupBrain, brainHealth, brainPaths, claudeProjectName, git } from "./brain";
import { repoRoot } from "./env";
import { ruleFolder, rolePrompt, teamRuleFile } from "./team/terminals";

let temporary: string[] = [];
afterEach(() => {
  for (const d of temporary) rmSync(d, { recursive: true, force: true });
  temporary = [];
});

function setup() {
  const root = mkdtempSync(join(tmpdir(), "ws-beyin-kur-"));
  const home = mkdtempSync(join(tmpdir(), "ws-ev-"));
  temporary.push(root, home);
  mkdirSync(join(root, "veri", "referanslar"), { recursive: true });
  writeFileSync(join(root, "veri", "owner-profile.md"), "# Profil\n");
  mkdirSync(join(root, "projeler", "robot", ".hafiza"), { recursive: true });
  writeFileSync(join(root, "projeler", "robot", ".hafiza", "durum.md"), "durum\n");
  const memory = join(home, ".claude", "projects", claudeProjectName(root), "memory");
  mkdirSync(memory, { recursive: true });
  writeFileSync(join(memory, "MEMORY.md"), "- ders\n");
  return { kok: root, ev: home, y: brainPaths(root, repoRoot, home) };
}

describe("beyin kur", () => {
  it("claude proje adı Claude Code'un klasör adıyla aynı", () => {
    expect(claudeProjectName("C:\\workspace")).toBe("C--workspace");
  });

  it("beyni kurar, eski yerler bağlantıyla çalışır, istem beyinden yüklenir; tekrar çalıştırmak güvenli", () => {
    const { kok: root, y } = setup();
    setupBrain(y);
    expect(saveBrain(y.beyin, "Init brain")).toContain("Init brain");

    // Kimlik: aynı dosya — sistemin eski yola eklediği satır beyinde görünür.
    appendFileSync(join(root, "veri", "owner-profile.md"), "- yeni ret\n");
    expect(readFileSync(join(y.beyin, "kimlik", "owner-profile.md"), "utf8")).toContain(
      "yeni ret",
    );

    // Dersler: Claude hafıza yolu junction, içerik beyinde; orijinal yedekte durur.
    expect(lstatSync(y.claudeMemory).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(y.claudeMemory, "MEMORY.md"), "utf8")).toBe("- ders\n");
    writeFileSync(join(y.claudeMemory, "yeni.md"), "x");
    expect(existsSync(join(y.beyin, "dersler", "yeni.md"))).toBe(true);
    expect(existsSync(`${y.claudeMemory}.yedek-${new Date().toISOString().slice(0, 10)}`)).toBe(
      true,
    );

    // Projeler ve referanslar bağlantı; git'e yalnız dizin girer.
    expect(readFileSync(join(y.beyin, "projeler", "robot", "durum.md"), "utf8")).toBe("durum\n");
    expect(readFileSync(join(y.beyin, "projeler", "INDEX.md"), "utf8")).toContain("**robot**");
    const tracked = git(y.beyin, "ls-files");
    expect(tracked).toContain("projeler/INDEX.md");
    expect(tracked).toContain("dersler/MEMORY.md");
    expect(tracked).toMatch(/kurallar\/ekip\/(ortak|common)\.md/);
    expect(tracked).not.toContain("projeler/robot");
    expect(tracked).not.toContain("referanslar");

    // İstem yükleyici beyni okur.
    expect(ruleFolder(root)).toBe(join(y.beyin, "kurallar"));
    const commonFile = teamRuleFile(join(y.beyin, "kurallar"), "ortak.md");
    writeFileSync(
      commonFile,
      `${readFileSync(commonFile, "utf8")}\n- BEYIN-ISARETI\n`,
    );
    expect(rolePrompt(terminalRoleList()[0]!, root)).toContain("BEYIN-ISARETI");

    // İkinci kurulum bir şey bozmaz, beyindeki kural değişikliğini ezmez.
    expect(() => setupBrain(y)).not.toThrow();
    expect(rolePrompt(terminalRoleList()[0]!, root)).toContain("BEYIN-ISARETI");
  });

  it("bağlantı yerine duran eski kopyayı yedeğe taşır, junction kurar; ölü bağlantıyı kaldırır", () => {
    const { kok: root, y } = setup();
    setupBrain(y);
    saveBrain(y.beyin, "Init brain");
    // Bağlantıları izleyen bir kopya junction'ı eski içerikli gerçek klasöre çevirmiş.
    const link = join(y.beyin, "projeler", "robot");
    rmSync(link);
    mkdirSync(link);
    writeFileSync(join(link, "durum.md"), "eski durum\n");
    // Projesi kaldırılmış eski kopya da gerçek klasör olarak kalmış.
    mkdirSync(join(y.beyin, "projeler", "kaldirilan"));
    // Referans bağlantısı da kopyaya dönmüş.
    rmSync(join(y.beyin, "referanslar"));
    mkdirSync(join(y.beyin, "referanslar"));
    writeFileSync(join(y.beyin, "referanslar", "eski.md"), "eski");
    expect(brainHealth(y).join("\n")).toContain("is a real folder, not a link");
    expect(() => setupBrain(y)).not.toThrow();

    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(link, "durum.md"), "utf8")).toBe("durum\n");
    const backups = readdirSync(join(root, "veri", "yedek"));
    expect(backups).toHaveLength(1);
    const backup = join(root, "veri", "yedek", backups[0]!);
    expect(readFileSync(join(backup, "projects", "robot", "durum.md"), "utf8")).toBe("eski durum\n");
    expect(existsSync(join(backup, "projects", "kaldirilan"))).toBe(true);
    expect(readFileSync(join(backup, "references", "eski.md"), "utf8")).toBe("eski");
    expect(lstatSync(join(y.beyin, "referanslar")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(y.beyin, "projeler", "kaldirilan"))).toBe(false);
    expect(brainHealth(y)).toEqual([]);

    // Proje deposu kalkarsa ölü bağlantı kaldırılır, hedef aranmaz.
    rmSync(join(root, "projeler", "robot"), { recursive: true });
    setupBrain(y);
    expect(() => lstatSync(link)).toThrow();
  });

  it("kopmuş profil bağlantısını içerik aynıysa yeniden kurar, farklıysa dokunmaz", () => {
    const { kok: root, y } = setup();
    setupBrain(y);
    saveBrain(y.beyin, "Init brain");
    const profile = join(root, "veri", "owner-profile.md");
    const brainProfile = join(y.beyin, "kimlik", "owner-profile.md");
    const content = readFileSync(profile, "utf8");
    rmSync(profile);
    writeFileSync(profile, content);
    expect(brainHealth(y).join("\n")).toContain("hard link broken");
    expect(setupBrain(y).join("\n")).toContain("relinked");
    expect(statSync(profile, { bigint: true }).ino).toBe(statSync(brainProfile, { bigint: true }).ino);
    expect(brainHealth(y)).toEqual([]);

    rmSync(profile);
    writeFileSync(profile, "# Farklı\n");
    expect(setupBrain(y).join("\n")).toContain("merge them by hand");
    expect(readFileSync(profile, "utf8")).toBe("# Farklı\n");
    expect(readFileSync(brainProfile, "utf8")).toBe(content);
  });
});

describe("beyin sağlık", () => {
  it("kurulu ve kayıtlı beyin sağlıklı", () => {
    const { y } = setup();
    setupBrain(y);
    saveBrain(y.beyin, "Init brain");
    expect(brainHealth(y)).toEqual([]);
  });

  it("profil sabit bağlantısı koparsa uyarır (silip yeniden yazan araç)", () => {
    const { kok: root, y } = setup();
    setupBrain(y);
    saveBrain(y.beyin, "Init brain");
    const profile = join(root, "veri", "owner-profile.md");
    rmSync(profile);
    writeFileSync(profile, "# Profil yeniden yazıldı\n");
    expect(brainHealth(y).join("\n")).toContain("hard link broken");
    rmSync(profile);
    expect(brainHealth(y).join("\n")).toContain(`${profile} is missing`);
  });

  it("eski kaydedilmemiş değişikliği gün sayısıyla bildirir, tazesini bildirmez", () => {
    const { y } = setup();
    setupBrain(y);
    saveBrain(y.beyin, "Init brain");
    const lesson = join(y.beyin, "dersler", "yeni-ders.md");
    writeFileSync(lesson, "ders\n");
    expect(brainHealth(y)).toEqual([]);
    const old = new Date(Date.now() - 5 * 86_400_000);
    utimesSync(lesson, old, old);
    expect(brainHealth(y)).toEqual([
      "unsaved changes for 5 days in 1 file(s); run beyin kaydet",
    ]);
  });
});
