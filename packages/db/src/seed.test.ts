import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { projects, roleStatus, roles } from "./schema";
import { seed } from "./seed";

describe("migrasyon + seed", () => {
  let dir: string;
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("boş dosyadan şemayı kurar ve seed'i iki kez güvenle uygular", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });

    const first = seed(db, { workspaceRoot: "C:\\Workspace" });
    expect(first.projects).toBe(1);
    expect(first.roles).toBe(10);

    const second = seed(db, { workspaceRoot: "C:\\Workspace" });
    expect(second.projects).toBe(0);
    expect(second.roles).toBe(0);

    const project = db.select().from(projects).get();
    expect(project?.slug).toBe("robot-projesi");
    expect(project?.name).toBe("Sample Robotics");
    expect(project?.repoPath).toBe("C:\\Workspace\\projeler\\robot-projesi");

    const active = db
      .select()
      .from(roles)
      .all()
      .filter((r) => r.active);
    expect(active.map((r) => r.code).sort()).toEqual(
      [
        "coordinator",
        "electronics_engineer",
        "mechanical_engineer",
        "qa_engineer",
        "research_analyst",
        "software_engineer",
      ].sort(),
    );

    // Direktör ajan değil: role_status satırı olmamalı
    const statuses = db.select().from(roleStatus).all();
    expect(statuses.find((s) => s.role === "director")).toBeUndefined();
    expect(statuses).toHaveLength(9);

    expect(sqlite.pragma("journal_mode", { simple: true })).toBe("wal");
    sqlite.close();
  });

  it("temiz kurulumda örnek proje eklenmez (sampleProject: false)", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const result = seed(db, { workspaceRoot: "C:\\Workspace", sampleProject: false });
    expect(result.projects).toBe(0);
    expect(db.select().from(projects).all()).toHaveLength(0);
    expect(db.select().from(roles).all().length).toBeGreaterThan(0);
    sqlite.close();
  });

  it("sistem projesinin eski varsayılan adı Mensyn olur; başka ada dokunulmaz", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const add = (slug: string, name: string) =>
      db
        .insert(projects)
        .values({ slug, name, category: "aktif", repoPath: `x/${slug}` })
        .run();
    add("workspace", "Workspace");
    add("diger", "Workspace");
    seed(db, { workspaceRoot: "C:\\kok", sampleProject: false });
    const name = (slug: string) =>
      db
        .select()
        .from(projects)
        .all()
        .find((p) => p.slug === slug)?.name;
    expect(name("workspace")).toBe("Mensyn");
    expect(name("diger")).toBe("Workspace");
    db.update(projects).set({ name: "Benim sistemim" }).run();
    seed(db, { workspaceRoot: "C:\\kok", sampleProject: false });
    expect(name("workspace")).toBe("Benim sistemim");
    sqlite.close();
  });
});
