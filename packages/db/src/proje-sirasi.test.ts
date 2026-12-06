import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { projects } from "./schema";
import { asc } from "drizzle-orm";
import { projectOrderRead, sortByProjectOrder, projectOrderWrite } from "./proje-sirasi";

describe("proje sırası", () => {
  let dir: string;
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("yazılan sırayı okur; tekrar ve geçersiz slug atılır", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    expect(projectOrderRead(db)).toEqual([]);
    expect(projectOrderWrite(db, ["b", "a", "b", "../x", ""])).toEqual(["b", "a"]);
    projectOrderWrite(db, ["c", "a"]);
    expect(projectOrderRead(db)).toEqual(["c", "a"]);
    sqlite.close();
  });

  it("kayıtlı sıraya dizer, sırada olmayanları sona ekler", () => {
    const p = (slug: string) => ({ slug });
    const list = [p("a"), p("b"), p("c"), p("d")];
    expect(sortByProjectOrder(list, ["c", "yok", "a"]).map((x) => x.slug)).toEqual([
      "c",
      "a",
      "b",
      "d",
    ]);
    expect(sortByProjectOrder(list, []).map((x) => x.slug)).toEqual(["a", "b", "c", "d"]);
  });

  it("yazılan sıra projects.priority'ye yansır (ilk proje 1, küçük değer önce)", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const add = (slug: string, priority: number) =>
      db
        .insert(projects)
        .values({ slug, name: slug, category: "aktif", priority, repoPath: slug })
        .run();
    add("a", 1);
    add("b", 2);
    add("c", 3);
    add("d", 4);
    const read = () =>
      db
        .select()
        .from(projects)
        .orderBy(asc(projects.priority))
        .all()
        .map((p) => p.slug);
    // Kaydedilmemişken dokunulmaz.
    expect(read()).toEqual(["a", "b", "c", "d"]);
    projectOrderWrite(db, ["c", "yok", "a"]);
    expect(read()).toEqual(["c", "a", "b", "d"]);
    expect(
      db
        .select()
        .from(projects)
        .all()
        .find((p) => p.slug === "c")?.priority,
    ).toBe(1);
    sqlite.close();
  });
});
