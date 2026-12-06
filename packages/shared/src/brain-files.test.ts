import { execFileSync } from "node:child_process";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  brainFileAt,
  brainHistory,
  brainVersion,
  foldKeep,
  listBrainFiles,
  locate,
  readBrainFile,
  revertBrainFile,
  searchBrainFiles,
  writeBrainFile,
  type BrainContext,
} from "./brain-files";

const git = (dir: string, ...a: string[]) =>
  execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", windowsHide: true }).trim();

function initRepo(dir: string) {
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "t@example.com");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
}

const PROFILE = "# Profil\n\n## Tasarım\n- Sade, koyu tema, tek vurgu rengi var.\n";

describe("beyin dosyaları", () => {
  let root: string;
  let ctx: BrainContext;
  let dataProfile: string;
  let projectRepo: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ws-beyin-"));
    const brain = join(root, "data", "knowledge");
    mkdirSync(join(brain, "identity"), { recursive: true });
    mkdirSync(join(brain, "rules", "playbooks"), { recursive: true });
    mkdirSync(join(brain, "lessons"), { recursive: true });
    mkdirSync(join(brain, "projects"), { recursive: true });
    writeFileSync(join(brain, "rules", "playbooks", "code.md"), "# Kod\n\nTest çalıştır.\n");
    writeFileSync(join(brain, "rules", "team.md"), "# Ekip\n\nOrtak kurallar.\n");
    writeFileSync(
      join(brain, "lessons", "always-turkish.md"),
      "---\nname: Hep Türkçe\n---\nAli ile **Türkçe** konuş. Çalışma düzeni.\n",
    );
    writeFileSync(join(brain, "INDEX.md"), "# Dizin\n");
    writeFileSync(
      join(brain, "lessons", "short-voice.md"),
      "---\nname: sesli-kisa\n---\nKısa cevap.\n",
    );
    writeFileSync(
      join(brain, "lessons", "MEMORY.md"),
      "- [Sesli modda kısa cevap](short-voice.md) — tek cümle\n",
    );
    writeFileSync(join(brain, ".gitignore"), "/references\n/projects/*\n");
    // Profil: veri\ ile sabit bağlantı.
    dataProfile = join(root, "data", "owner-profile.md");
    writeFileSync(dataProfile, PROFILE);
    linkSync(dataProfile, join(brain, "identity", "owner-profile.md"));
    initRepo(brain);
    // Proje: kendi deposu, beyinde junction.
    projectRepo = join(root, "projects", "robot-projesi");
    mkdirSync(join(projectRepo, ".memory"), { recursive: true });
    writeFileSync(join(projectRepo, ".memory", "status.md"), "# Durum\n\nKol monte.\n");
    writeFileSync(join(projectRepo, "README.md"), "# Robot\n");
    initRepo(projectRepo);
    symlinkSync(join(projectRepo, ".memory"), join(brain, "projects", "robot-projesi"), "junction");
    // Referanslar: git dışı, junction.
    const refs = join(root, "data", "references");
    mkdirSync(join(refs, "ui", "ornek"), { recursive: true });
    writeFileSync(join(refs, "ui", "ornek", "NEDEN.md"), "# Neden\n\nSade.\n");
    writeFileSync(join(refs, "ui", "ornek", "shot.png"), "x");
    symlinkSync(refs, join(brain, "references"), "junction");
    ctx = {
      brain,
      projects: join(root, "projects"),
      backupDir: join(root, "data", "backup", "brain"),
      profile: dataProfile,
    };
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("ağaç: kategoriler, başlıklar, junction içleri; görseller ve .git yok", () => {
    const files = listBrainFiles(ctx);
    const by = Object.fromEntries(files.map((f) => [f.id, f]));
    expect(by["identity/owner-profile.md"]?.category).toBe("identity");
    expect(by["rules/playbooks/code.md"]?.category).toBe("playbooks");
    expect(by["rules/team.md"]?.category).toBe("rules");
    expect(by["lessons/always-turkish.md"]?.title).toBe("Hep Türkçe");
    expect(by["lessons/short-voice.md"]?.title).toBe("Sesli modda kısa cevap");
    expect(by["projects/robot-projesi/status.md"]).toMatchObject({
      category: "projects",
      folder: "robot-projesi",
      title: "Durum",
    });
    expect(by["references/ui/ornek/NEDEN.md"]).toMatchObject({
      category: "references",
      folder: "ui/ornek",
    });
    expect(by["INDEX.md"]?.category).toBe("general");
    expect(files.some((f) => f.id.endsWith(".png") || f.id.includes(".git"))).toBe(false);
  });

  it("yol güvenliği: .., mutlak, ters bölü, nokta klasörü, uzantı reddedilir", () => {
    for (const bad of [
      "../x.md",
      "/etc/x.md",
      "C:/x.md",
      "lessons\\a.md",
      ".git/config",
      "lessons/../INDEX.md",
      "references/ui/ornek/shot.png",
      "yok.md",
      5,
    ])
      expect(locate(ctx, bad)).toBeNull();
    expect(locate(ctx, "lessons/always-turkish.md")).not.toBeNull();
  });

  it("kaydet: yedek alır, yerinde yazar (sabit bağlantı korunur), yalnız o dosyayı commit'ler", () => {
    // Başka staged bir değişiklik commit'e karışmamalı.
    writeFileSync(join(ctx.brain, "INDEX.md"), "# Dizin\n\nyeni\n");
    git(ctx.brain, "add", "INDEX.md");
    const f = readBrainFile(ctx, "identity/owner-profile.md")!;
    const next = `${PROFILE}- Yuvarlak köşe.\n`;
    const r = writeBrainFile(ctx, f.id, next, { ifMatch: f.version, note: "Köşe notu" });
    expect(r).toMatchObject({ ok: true, changed: true });
    if (!r.ok) return;
    expect(r.commit).toMatch(/^[0-9a-f]{7,}$/);
    expect(readFileSync(dataProfile, "utf8")).toBe(next);
    const a = statSync(dataProfile, { bigint: true });
    const b = statSync(join(ctx.brain, "identity", "owner-profile.md"), { bigint: true });
    expect(a.ino).toBe(b.ino);
    expect(git(ctx.brain, "show", "--name-only", "--format=%s", "HEAD").split("\n")).toEqual([
      "Köşe notu",
      "",
      "identity/owner-profile.md",
    ]);
    expect(git(ctx.brain, "diff", "--cached", "--name-only")).toBe("INDEX.md");
    expect(readdirSync(ctx.backupDir)).toHaveLength(1);
  });

  it("çakışma: dosya dışarıda değişmişse yazmaz, güncel içeriği döner", () => {
    const f = readBrainFile(ctx, "lessons/always-turkish.md")!;
    writeFileSync(join(ctx.brain, "lessons", "always-turkish.md"), "dışarıdan değişti\n");
    const r = writeBrainFile(ctx, f.id, "benim taslağım\n", { ifMatch: f.version });
    expect(r).toMatchObject({
      ok: false,
      error: "conflict",
      current: { markdown: "dışarıdan değişti\n" },
    });
    expect(readFileSync(join(ctx.brain, "lessons", "always-turkish.md"), "utf8")).toBe(
      "dışarıdan değişti\n",
    );
    expect(writeBrainFile(ctx, f.id, "x\n", { ifMatch: null })).toMatchObject({
      ok: false,
      error: "no-version",
    });
  });

  it("doğrulama: boş metin, kontrol karakteri, profil başlıksız reddedilir", () => {
    const l = readBrainFile(ctx, "rules/team.md")!;
    expect(writeBrainFile(ctx, l.id, "   \n", { ifMatch: l.version })).toMatchObject({
      error: "empty",
    });
    expect(writeBrainFile(ctx, l.id, "a\u0007b", { ifMatch: l.version })).toMatchObject({
      error: "control-chars",
    });
    const p = readBrainFile(ctx, "identity/owner-profile.md")!;
    expect(
      writeBrainFile(ctx, p.id, "başlıksız ama yeterince uzun bir profil metni burada duruyor.", {
        ifMatch: p.version,
      }),
    ).toMatchObject({ error: "profile" });
  });

  it("proje hafızası: junction üzerinden projenin deposuna commit, junction bozulmaz", () => {
    const f = readBrainFile(ctx, "projects/robot-projesi/status.md")!;
    expect(f.history).toBe("git");
    const r = writeBrainFile(ctx, f.id, "# Durum\n\nKol monte, test edildi.\n", {
      ifMatch: f.version,
    });
    expect(r.ok && r.commit).toBeTruthy();
    expect(git(projectRepo, "log", "-1", "--name-only", "--format=")).toBe(".memory/status.md");
    expect(git(projectRepo, "status", "--porcelain")).toBe("");
    expect(readFileSync(join(projectRepo, ".memory", "status.md"), "utf8")).toContain(
      "test edildi",
    );
    expect(git(ctx.brain, "status", "--porcelain")).toBe("");
  });

  it("geçmiş ve geri al: eski sürüm yeni commit olarak yazılır", () => {
    const id = "rules/team.md";
    let f = readBrainFile(ctx, id)!;
    writeBrainFile(ctx, id, "# Ekip\n\nİkinci sürüm.\n", { ifMatch: f.version });
    f = readBrainFile(ctx, id)!;
    const h = brainHistory(ctx, id)!;
    expect(h.map((e) => e.message)).toEqual(["Edit rules/team.md", "init"]);
    expect(brainFileAt(ctx, id, h[1]!.rev)).toBe("# Ekip\n\nOrtak kurallar.\n");
    const r = revertBrainFile(ctx, id, h[1]!.rev, { ifMatch: f.version });
    expect(r.ok).toBe(true);
    expect(readBrainFile(ctx, id)!.markdown).toBe("# Ekip\n\nOrtak kurallar.\n");
    expect(brainHistory(ctx, id)!).toHaveLength(3);
    expect(brainFileAt(ctx, id, "HEAD; rm -rf")).toBeNull();
  });

  it("referans: git yok, geçmiş yedeklerden; geri al yedekten", () => {
    const id = "references/ui/ornek/NEDEN.md";
    let f = readBrainFile(ctx, id)!;
    expect(f.history).toBe("backup");
    const r = writeBrainFile(ctx, id, "# Neden\n\nDaha sade.\n", { ifMatch: f.version });
    expect(r).toMatchObject({ ok: true, commit: null });
    const h = brainHistory(ctx, id)!;
    expect(h).toHaveLength(1);
    expect(brainFileAt(ctx, id, h[0]!.rev)).toBe("# Neden\n\nSade.\n");
    expect(brainFileAt(ctx, id, "backup:../../x.md")).toBeNull();
    f = readBrainFile(ctx, id)!;
    expect(revertBrainFile(ctx, id, h[0]!.rev, { ifMatch: f.version }).ok).toBe(true);
    expect(readBrainFile(ctx, id)!.markdown).toBe("# Neden\n\nSade.\n");
  });

  it("CRLF dosyada satır sonu düzeni korunur; aynı içerik dokunulmaz", () => {
    const p = join(ctx.brain, "rules", "team.md");
    writeFileSync(p, "# Ekip\r\n\r\nA\r\n");
    const f = readBrainFile(ctx, "rules/team.md")!;
    const same = writeBrainFile(ctx, f.id, "# Ekip\n\nA\n", { ifMatch: f.version });
    expect(same).toMatchObject({ ok: true, changed: false });
    writeBrainFile(ctx, f.id, "# Ekip\n\nB\n", { ifMatch: f.version });
    expect(readFileSync(p, "utf8")).toBe("# Ekip\r\n\r\nB\r\n");
  });

  it("arama: Türkçe katlama, ad eşleşmesi önde, vurgu aralıkları", () => {
    expect(foldKeep("İŞÇİ Çalışma")).toBe("isci calisma");
    const hits = searchBrainFiles(ctx, "calisma");
    expect(hits.map((h) => h.id)).toEqual(["lessons/always-turkish.md"]);
    const [m] = hits[0]!.marks;
    expect(hits[0]!.snippet.slice(m![0], m![1])).toBe("Çalışma");
    const byName = searchBrainFiles(ctx, "status");
    expect(byName[0]).toMatchObject({ id: "projects/robot-projesi/status.md", inName: true });
    expect(searchBrainFiles(ctx, "   ")).toEqual([]);
    expect(brainVersion("a")).toHaveLength(16);
  });
});
