// Sürüm klasörü düzeninde system bir worktree'dir: git okunamasa da commit .git dosyasından okunur ve
// commit'siz sonuç önbelleğe alınmaz (sağlık kontrolü güncellemeyi boşuna geri aldırmasın).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SHA = "a2085770c0ffee00112233445566778899aabbcc";
let root: string;

beforeEach(() => {
  vi.resetModules();
  root = mkdtempSync(join(tmpdir(), "surum-"));
  mkdirSync(join(root, "apps", "web"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "0.9.1" }));
  vi.spyOn(process, "cwd").mockReturnValue(join(root, "apps", "web"));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("versionInfo", () => {
  it("reads a detached worktree HEAD through the gitdir file when git cannot", async () => {
    // Geçersiz depo: git rev-parse burada düşer, yedek yol devreye girer.
    const gitDir = join(root, "repo.git", "worktrees", "v0.9.1");
    mkdirSync(gitDir, { recursive: true });
    writeFileSync(join(gitDir, "HEAD"), `${SHA}\n`);
    writeFileSync(join(root, ".git"), `gitdir: ${gitDir}\n`);
    const { versionInfo } = await import("./version");
    expect(versionInfo()).toMatchObject({ version: "0.9.1", commit: SHA.slice(0, 8) });
  });

  it("does not cache a missing commit", async () => {
    const { versionInfo } = await import("./version");
    expect(versionInfo().commit).toBeNull();
    mkdirSync(join(root, "gitdir"), { recursive: true });
    writeFileSync(join(root, "gitdir", "HEAD"), `${SHA}\n`);
    writeFileSync(join(root, ".git"), "gitdir: gitdir\n");
    expect(versionInfo().commit).toBe(SHA.slice(0, 8));
  });
});
