import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, projects, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { backupIfDue, pruneOld, shouldBackup } from "./backup";
import { git } from "./git/worktree";

describe("büyük dosya yedeği", () => {
  let root: string;
  let repo: string;
  let db: Db;
  let close: () => void;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "ws-yedek-"));
    repo = join(root, "projeler", "kol");
    mkdirSync(join(repo, "cad"), { recursive: true });
    mkdirSync(join(repo, "node_modules", "x"), { recursive: true });
    await git(["init", "-q", "-b", "main", repo], root);
    writeFileSync(join(repo, ".gitignore"), "cad/\n*.stl\nnode_modules/\n.env\n");
    writeFileSync(join(repo, "README.md"), "# kol\n");
    writeFileSync(join(repo, "cad", "govde.SLDPRT"), "v1");
    writeFileSync(join(repo, "parca.stl"), "stl");
    writeFileSync(join(repo, "node_modules", "x", "i.js"), "x");
    writeFileSync(join(repo, ".env"), "SECRET=1");
    const opened = openDatabase({
      path: join(root, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    db.insert(projects)
      .values({ id: "p", slug: "kol", name: "Kol", category: "aktif", priority: 1, repoPath: repo })
      .run();
  });
  afterEach(() => {
    close();
    rmSync(root, { recursive: true, force: true });
  });

  it("yalnızca git dışı proje dosyaları; bağımlılıklar ve gizli dosyalar hariç", async () => {
    const s = await backupIfDue(db, root, new Date("2026-09-27T03:00:00Z"));
    expect(s).toMatchObject({ files: 2, copied: 2, errors: [] });
    const backupDir = join(root, "depo", "kol");
    expect(readFileSync(join(backupDir, "cad", "govde.SLDPRT"), "utf8")).toBe("v1");
    expect(existsSync(join(backupDir, "parca.stl"))).toBe(true);
    expect(existsSync(join(backupDir, "README.md"))).toBe(false);
    expect(existsSync(join(backupDir, ".env"))).toBe(false);
    expect(existsSync(join(backupDir, "node_modules"))).toBe(false);
  });

  it("24 saatte bir; değişen dosyanın eski kopyası _onceki'ye, silinen dosya yedekte kalır", async () => {
    await backupIfDue(db, root, new Date("2026-09-27T03:00:00Z"));
    expect(await backupIfDue(db, root, new Date("2026-09-27T20:00:00Z"))).toBeNull();

    writeFileSync(join(repo, "cad", "govde.SLDPRT"), "v2-daha-uzun");
    utimesSync(join(repo, "cad", "govde.SLDPRT"), new Date(), new Date(Date.now() + 60_000));
    rmSync(join(repo, "parca.stl"));
    const s = await backupIfDue(db, root, new Date("2026-09-28T03:00:00Z"));
    expect(s).toMatchObject({ files: 1, copied: 1 });
    const backupDir = join(root, "depo");
    expect(readFileSync(join(backupDir, "kol", "cad", "govde.SLDPRT"), "utf8")).toBe(
      "v2-daha-uzun",
    );
    expect(
      readFileSync(join(backupDir, "_onceki", "2026-09-28", "kol", "cad", "govde.SLDPRT"), "utf8"),
    ).toBe("v1");
    expect(existsSync(join(backupDir, "kol", "parca.stl"))).toBe(true);
  });

  it("30 günden eski önceki sürümler silinir", () => {
    const prev = join(root, "depo", "_onceki");
    mkdirSync(join(prev, "2026-08-01"), { recursive: true });
    mkdirSync(join(prev, "2026-09-20"), { recursive: true });
    pruneOld(prev, new Date("2026-09-28T00:00:00Z"));
    expect(existsSync(join(prev, "2026-08-01"))).toBe(false);
    expect(existsSync(join(prev, "2026-09-20"))).toBe(true);
  });

  it("filtre", () => {
    expect(shouldBackup("cad/a.SLDPRT")).toBe(true);
    expect(shouldBackup("app/node_modules/a.js")).toBe(false);
    expect(shouldBackup("pcb/x-backups/a.zip")).toBe(false);
    expect(shouldBackup(".env.local")).toBe(false);
    expect(shouldBackup("cad/~$govde.SLDPRT")).toBe(false);
  });
});
