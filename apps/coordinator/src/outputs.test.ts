// Dosya çıktıları: .ciktilar commit'lenmez, teslimde kalıcı klasöre kopyalanır.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commitAll, git } from "./git/worktree";
import { collectOutputs, documentToolEnv, listFiles, outputsRoot } from "./outputs";

describe("dosya çıktıları", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-cikti-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it(".ciktilar ve .ciktilar-calisma görev commit'ine girmez", async () => {
    const repo = join(dir, "repo");
    await git(["init", "-b", "main", repo], dir);
    await git(["config", "user.name", "Test"], repo);
    await git(["config", "user.email", "t@example.com"], repo);
    await git(["config", "commit.gpgsign", "false"], repo);
    mkdirSync(join(repo, ".ciktilar"));
    mkdirSync(join(repo, ".ciktilar-calisma"));
    writeFileSync(join(repo, ".ciktilar", "Rapor.pdf"), "pdf");
    writeFileSync(join(repo, ".ciktilar-calisma", "betik.cjs"), "x");
    expect(await commitAll(repo, "yalnız çıktı")).toBe(false);

    writeFileSync(join(repo, "README.md"), "# x\n");
    expect(await commitAll(repo, "kod")).toBe(true);
    const tracked = await git(["ls-files"], repo);
    expect(tracked.trim().split("\n")).toEqual(["README.md"]);
  });

  it("teslimde dosyalar kopyalanır; yeniden teslim eskisinin yerine geçer", () => {
    const wt = join(dir, "wt");
    const root = outputsRoot(join(dir, "veri", "workspace.db"));
    expect(root).toBe(join(dir, "veri", "ciktilar"));
    mkdirSync(join(wt, ".ciktilar", "ekler"), { recursive: true });
    writeFileSync(join(wt, ".ciktilar", "Sunum.pptx"), "pptx");
    writeFileSync(join(wt, ".ciktilar", "ekler", "grafik.png"), "png");

    const files = collectOutputs(wt, root, "gorev-1");
    expect(files.map((f) => f.ad)).toEqual(["Sunum.pptx", "ekler/grafik.png"]);
    expect(readFileSync(join(root, "gorev-1", "ekler", "grafik.png"), "utf8")).toBe("png");

    rmSync(join(wt, ".ciktilar", "ekler"), { recursive: true });
    collectOutputs(wt, root, "gorev-1");
    expect(listFiles(join(root, "gorev-1")).map((f) => f.ad)).toEqual(["Sunum.pptx"]);

    rmSync(join(wt, ".ciktilar"), { recursive: true });
    expect(collectOutputs(wt, root, "gorev-1")).toEqual([]);
    expect(existsSync(join(root, "gorev-1"))).toBe(false);
  });

  it("belge araçları PATH ve NODE_PATH ile açılır; mevcut PATH korunur", () => {
    const env = documentToolEnv({ Path: `C:\\a${delimiter}C:\\b` });
    expect(Object.keys(env).sort()).toEqual(["NODE_PATH", "Path"]);
    expect(env.Path!.split(delimiter)[0]).toMatch(/packages[\\/]belge[\\/]bin$/);
    expect(env.Path).toContain("C:\\b");
    expect(env.NODE_PATH).toMatch(/node_modules$/);
    // Her araç komutu PATH'teki klasörde gerçekten var (Windows için .cmd dahil).
    for (const tool of ["belge", "cad", "eda", "nazik", "yazici"]) {
      const folder = env
        .Path!.split(delimiter)
        .find((p) => p.endsWith(join("packages", tool, "bin")));
      expect(folder, tool).toBeDefined();
      expect(existsSync(join(folder!, `${tool}.cmd`)), tool).toBe(true);
    }
  });
});
