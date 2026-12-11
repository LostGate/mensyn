// Canlı güncelleme HEAD'i git süreci açmadan okur (eşzamanlı git olay döngüsünü kilitliyordu).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { gitReader, readGitHead } from "./live-update";

const root = mkdtempSync(join(tmpdir(), "git-head-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const A = "a".repeat(40);
const B = "b".repeat(40);

function repo(name: string, files: Record<string, string>): string {
  const dir = join(root, name);
  for (const [p, text] of Object.entries(files)) {
    const f = join(dir, ".git", p);
    mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(f, text);
  }
  return dir;
}

describe("readGitHead", () => {
  it("gevşek ref, packed-refs ve ayrık HEAD", () => {
    expect(
      readGitHead(repo("gevsek", { HEAD: "ref: refs/heads/main\n", "refs/heads/main": `${A}\n` })),
    ).toEqual({
      sha: A,
      branch: "main",
    });
    expect(
      readGitHead(
        repo("paketli", {
          HEAD: "ref: refs/heads/ws/x-y\n",
          "packed-refs": `# pack-refs with: peeled fully-peeled sorted\n${A} refs/heads/main\n${B} refs/heads/ws/x-y\n`,
        }),
      ),
    ).toEqual({ sha: B, branch: "ws/x-y" });
    expect(readGitHead(repo("ayrik", { HEAD: `${B}\n` }))).toEqual({ sha: B, branch: null });
  });

  it("okunamayan durumda null (çağıran git'e düşer)", () => {
    expect(readGitHead(repo("refsiz", { HEAD: "ref: refs/heads/main\n" }))).toBeNull();
    expect(readGitHead(join(root, "yok"))).toBeNull();
    // worktree: .git bir dosya
    const wt = join(root, "worktree");
    mkdirSync(wt);
    writeFileSync(join(wt, ".git"), "gitdir: C:/x/.git/worktrees/y\n");
    expect(readGitHead(wt)).toBeNull();
  });

  it("gerçek depoda git ile aynı sonucu verir", () => {
    const dir = join(root, "gercek");
    mkdirSync(dir);
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: dir, windowsHide: true }).toString().trim();
    git("init", "-q", "-b", "main");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "ilk");
    const reader = gitReader(dir);
    expect(reader.head()).toBe(git("rev-parse", "HEAD"));
    expect(reader.dal()).toBe("main");
    git("pack-refs", "--all");
    expect(readGitHead(dir)?.sha).toBe(git("rev-parse", "HEAD"));
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "iki");
    expect(reader.head()).toBe(git("rev-parse", "HEAD"));
  });
});
