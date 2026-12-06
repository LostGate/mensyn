import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { branchNameFor, createWorktree, git, removeWorktree, slugify } from "./worktree";

describe("slugify / branchNameFor", () => {
  it("Türkçe karakterleri sadeleştirir", () => {
    expect(slugify("README'yi İyileştir: Şema & Güç")).toBe("readme-yi-iyilestir-sema-guc");
    expect(slugify("   ")).toBe("task");
    expect(slugify("a".repeat(50)).length).toBe(32);
  });
  it("dal adı ws/ öneki taşır", () => {
    expect(branchNameFor("0123456789abcdef", "Motor sürücü")).toBe("ws/01234567-motor-surucu");
  });
});

describe("worktree yaşam döngüsü", () => {
  let root: string;
  let repo: string;
  let worktreeDir: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "ws-git-"));
    repo = join(root, "repo");
    worktreeDir = join(root, "worktrees");
    await git(["init", "-b", "main", repo], root);
    writeFileSync(join(repo, "README.md"), "# test\n");
    await git(["add", "README.md"], repo);
    await git(
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        "init",
      ],
      repo,
    );
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("dal ve worktree oluşturur, tekrar çağrı aynı sonucu verir, sonra temizler", async () => {
    const taskId = "abcdef12-0000-4000-8000-000000000000";
    const info = await createWorktree({ repoPath: repo, worktreeDir, taskId, title: "İlk görev" });
    expect(info.branch).toBe("ws/abcdef12-ilk-gorev");
    expect(existsSync(join(info.path, "README.md"))).toBe(true);
    expect(await git(["rev-parse", "--abbrev-ref", "HEAD"], info.path)).toBe(
      "ws/abcdef12-ilk-gorev",
    );

    const again = await createWorktree({ repoPath: repo, worktreeDir, taskId, title: "İlk görev" });
    expect(again.path).toBe(info.path);

    // worktree'de değişiklik ana depoya sızmaz
    writeFileSync(join(info.path, "yeni.txt"), "x");
    expect(existsSync(join(repo, "yeni.txt"))).toBe(false);

    await removeWorktree({
      repoPath: repo,
      worktreePath: info.path,
      branch: info.branch,
      deleteBranch: true,
    });
    expect(existsSync(info.path)).toBe(false);
    expect(await git(["branch", "--list", info.branch], repo)).toBe("");
    expect(await git(["worktree", "list", "--porcelain"], repo)).not.toContain("abcdef12");
  });
});
