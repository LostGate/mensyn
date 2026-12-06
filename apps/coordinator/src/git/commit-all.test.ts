import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { commitAll, git } from "./worktree";

describe("commitAll", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.each([
    [
      "projenin .gitignore'u teslim klasörlerini zaten yok sayıyor",
      ".ciktilar/\n.ciktilar-calisma/\n",
    ],
    ["yok saymıyor", ""],
  ])("%s: teslim klasörleri commit'e girmez, iş commit'lenir", async (_, ignore) => {
    dir = mkdtempSync(join(tmpdir(), "ws-commit-"));
    await git(["init", "-q", "-b", "main", dir], tmpdir());
    await git(["config", "user.name", "T"], dir);
    await git(["config", "user.email", "t@example.com"], dir);
    writeFileSync(join(dir, ".gitignore"), ignore || "# yok\n");
    await git(["add", "-A"], dir);
    await git(["commit", "-q", "-m", "init"], dir);
    mkdirSync(join(dir, ".ciktilar"));
    mkdirSync(join(dir, ".ciktilar-calisma"));
    writeFileSync(join(dir, ".ciktilar", "parca.stl"), "stl");
    writeFileSync(join(dir, ".ciktilar-calisma", "betik.py"), "x");
    writeFileSync(join(dir, "model.py"), "print(1)\n");
    expect(await commitAll(dir, "ws: deneme")).toBe(true);
    expect(await git(["show", "--name-only", "--format=", "HEAD"], dir)).toBe("model.py");
  });
});
