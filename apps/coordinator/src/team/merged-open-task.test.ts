// Teslim edilmeden bitmiş görev: gerçek git deposunda dal main'e girmiş mi (yerel ya da origin kopyası).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mergedBranch } from "./merged-open-task";

let repo: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repo, windowsHide: true, stdio: "pipe" }).toString().trim();
const commit = (file: string, at: number) => {
  writeFileSync(join(repo, file), file);
  git("add", file);
  const date = new Date(at).toISOString();
  execFileSync("git", ["commit", "-q", "-m", file], {
    cwd: repo,
    windowsHide: true,
    stdio: "pipe",
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
};

const GIVEN = Date.parse("2026-12-11T00:08:00Z");
const task = (topic: string | null) => ({ role: "calisan1", topic, givenAt: GIVEN });

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "birlesmis-"));
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.invalid");
  git("config", "user.name", "t");
  git("config", "commit.gpgsign", "false");
  commit("a", GIVEN - 3_600_000);
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("mergedBranch", () => {
  it("görevden sonra commit'lenip main'e birleşen dal bulunur", () => {
    git("checkout", "-q", "-b", "calisan1/yasam-dongusu");
    commit("b", GIVEN + 50 * 60_000);
    git("checkout", "-q", "main");
    expect(mergedBranch(repo, task("yasam-dongusu"))).toBeNull();
    git("merge", "-q", "--no-ff", "-m", "merge", "calisan1/yasam-dongusu");
    expect(mergedBranch(repo, task("yasam-dongusu"))).toMatchObject({
      branch: "calisan1/yasam-dongusu",
      base: "main",
      sha: git("rev-parse", "--short", "main"),
    });
  });

  it("yerel dal yoksa origin kopyasına bakar (PR akışı, Pixel #244)", () => {
    git("checkout", "-q", "-b", "tmp");
    commit("b", GIVEN + 50 * 60_000);
    git("update-ref", "refs/remotes/origin/calisan1/yasam-dongusu", "HEAD");
    git("checkout", "-q", "main");
    git("merge", "-q", "--ff-only", "tmp");
    git("branch", "-q", "-D", "tmp");
    expect(mergedBranch(repo, task("yasam-dongusu"))?.branch).toBe("origin/calisan1/yasam-dongusu");
  });

  it("görevden önceki eski dal, konusuz görev ve olmayan dal sayılmaz", () => {
    git("branch", "calisan1/eski");
    expect(mergedBranch(repo, task("eski"))).toBeNull();
    expect(mergedBranch(repo, task(null))).toBeNull();
    expect(mergedBranch(repo, task("yok"))).toBeNull();
  });
});
