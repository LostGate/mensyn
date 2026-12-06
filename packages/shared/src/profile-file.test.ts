import {
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PROFILE_BACKUP_LIMIT, readProfile, validateProfile, writeProfile } from "./profile-file";

const EXAMPLE = "# Profil\n\n## Tasarım\n- Sade, koyu tema, tek vurgu rengi.\n";

describe("profil dosyası", () => {
  let dir: string;
  let path: string;
  let backupDir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-profil-"));
    path = join(dir, "owner-profile.md");
    backupDir = join(dir, "backups", "profile");
    writeFileSync(path, EXAMPLE, "utf8");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("okur, yazar, yedek alır ve sürüm değişir", () => {
    const before = readProfile(path);
    expect(before.markdown).toBe(EXAMPLE);
    const newValue = `${EXAMPLE}- Yeni satır\n`;
    const result = writeProfile(path, newValue, { backupDir, ifMatch: before.version });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(readFileSync(path, "utf8")).toBe(newValue);
    expect(result.version).not.toBe(before.version);
    expect(result.backup && readFileSync(result.backup, "utf8")).toBe(EXAMPLE);
  });

  it("sabit bağlantıyı koparmaz: iki ad da yeni metni görür", () => {
    const second = join(dir, "kimlik-owner-profile.md");
    linkSync(path, second);
    const before = statSync(path);
    writeProfile(path, `${EXAMPLE}- Bağlantı\n`, { backupDir });
    expect(readFileSync(second, "utf8")).toContain("- Bağlantı");
    // Sil-yeniden-yaz değil: aynı dosya (inode) kalır, iki ad da ona bağlı.
    const after = statSync(path);
    expect(after.ino).toBe(before.ino);
    expect(after.nlink).toBe(2);
    expect(statSync(second).ino).toBe(after.ino);
  });

  it("arada değişmişse çakışma döner, dosyaya dokunmaz", () => {
    const old = readProfile(path).version;
    writeFileSync(path, `${EXAMPLE}- Ekip reti\n`, "utf8");
    const result = writeProfile(path, `${EXAMPLE}- Benim\n`, { backupDir, ifMatch: old });
    expect(result).toMatchObject({ ok: false, error: "conflict" });
    expect(readFileSync(path, "utf8")).toContain("- Ekip reti");
    expect(existsSync(backupDir)).toBe(false);
  });

  it("hatalı metni reddeder", () => {
    expect(validateProfile("")).toMatchObject({ ok: false, error: "too-short" });
    expect(validateProfile(42)).toMatchObject({ ok: false, error: "invalid" });
    expect(validateProfile(`Başlıksız metin ${"x".repeat(60)}`)).toMatchObject({
      ok: false,
      error: "no-heading",
    });
    expect(validateProfile(`${EXAMPLE}\u0000`)).toMatchObject({
      ok: false,
      error: "control-chars",
    });
    expect(validateProfile(`# P\n${"x".repeat(300 * 1024)}`)).toMatchObject({
      ok: false,
      error: "too-large",
    });
    expect(writeProfile(path, "", { backupDir }).ok).toBe(false);
    expect(readFileSync(path, "utf8")).toBe(EXAMPLE);
  });

  it("satır sonlarını LF yapar; değişiklik yoksa yedek almaz", () => {
    const result = writeProfile(path, EXAMPLE.replace(/\n/g, "\r\n"), { backupDir });
    expect(result).toMatchObject({ ok: true, backup: null });
    expect(readFileSync(path, "utf8")).toBe(EXAMPLE);
  });

  it(`en çok ${PROFILE_BACKUP_LIMIT} yedek tutar`, () => {
    for (let i = 0; i < PROFILE_BACKUP_LIMIT + 3; i++) {
      writeProfile(path, `${EXAMPLE}- ${i}\n`, {
        backupDir,
        now: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
      });
    }
    expect(readdirSync(backupDir)).toHaveLength(PROFILE_BACKUP_LIMIT);
  });
});
