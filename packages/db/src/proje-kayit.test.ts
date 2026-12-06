import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { projectNameChange, projectAdd } from "./proje-kayit";
import { projects } from "./schema";

describe("proje kaydı", () => {
  let dir: string;
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const open = () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    return openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
  };

  it("adı değiştirir, slug ve klasör aynı kalır", () => {
    const { db, sqlite } = open();
    projectAdd(db, { slug: "oyun-projesi", ad: "Yeni Roblox Oyunu", repoPath: "C:\\p\\r" });
    expect(projectNameChange(db, "oyun-projesi", "Cargo Drop")).toBe(true);
    expect(projectNameChange(db, "yok", "X")).toBe(false);
    const p = db.select().from(projects).get()!;
    expect([p.slug, p.name, p.repoPath]).toEqual(["oyun-projesi", "Cargo Drop", "C:\\p\\r"]);
    sqlite.close();
  });

  it("yeni projeyi en sona ekler, aynı slug'ı reddeder", () => {
    const { db, sqlite } = open();
    projectAdd(db, { slug: "a", ad: "A", repoPath: "C:\\p\\a" });
    projectAdd(db, { slug: "stake-oyun", ad: "Pebblepop", repoPath: "C:\\p\\s" });
    const s = db
      .select()
      .from(projects)
      .all()
      .find((x) => x.slug === "stake-oyun")!;
    expect(s.name).toBe("Pebblepop");
    expect(s.category).toBe("aktif");
    expect(s.priority).toBeGreaterThan(db.select().from(projects).all()[0]!.priority);
    expect(() => projectAdd(db, { slug: "a", ad: "B", repoPath: "C:\\p\\b" })).toThrow();
    sqlite.close();
  });
});
