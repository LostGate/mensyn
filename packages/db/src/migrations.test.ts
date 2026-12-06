import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { projects, tasks } from "./schema";
import { seed } from "./seed";

/**
 * Migrasyon klasörünü `dir` altına kopyalar ve journal'ı `lastTag` dahil olmak üzere keser.
 * Drizzle son uygulanan migrasyonun zamanından sonrakileri uyguladığı için ara bir
 * migrasyonu atlamak yerine journal'ın sonu kesilir.
 */
function migrationsUpTo(dir: string, lastTag: string): string {
  const folder = join(dir, `drizzle-${lastTag}`);
  cpSync(defaultMigrationsFolder(), folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { tag: string }[];
  };
  const end = journal.entries.findIndex((e) => e.tag === lastTag);
  expect(end).toBeGreaterThanOrEqual(0);
  journal.entries = journal.entries.slice(0, end + 1);
  writeFileSync(journalPath, JSON.stringify(journal));
  return folder;
}

// 0006_hizli_yol: tasks.fast_path + tasks.fast_path_exit_reason
describe("migrasyon 0006_hizli_yol", () => {
  let dir: string;
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("boş DB'de alanları varsayılanlarıyla kurar", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    seed(db, { workspaceRoot: "C:\\Workspace" });
    const projectId = (sqlite.prepare("SELECT id FROM projects").get() as { id: string }).id;

    const row = db.insert(tasks).values({ projectId, requestText: "x" }).returning().get();
    expect(row.fastPath).toBe(false);
    expect(row.fastPathExitReason).toBeNull();
    sqlite.close();
  });

  it("mevcut veriye sahip DB'de (0005'e kadar) sorunsuz uygulanır, eski satırlar fast_path=0 olur", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    // 0005'e kadar olan migrasyonları ayrı klasöre al
    const oldFolder = migrationsUpTo(dir, "0005_sohbet");

    const path = join(dir, "test.db");
    const old = openDatabase({ path, migrationsFolder: oldFolder });
    seed(old.db, { workspaceRoot: "C:\\Workspace" });
    const projectId = (old.sqlite.prepare("SELECT id FROM projects").get() as { id: string }).id;
    const now = new Date().toISOString();
    old.sqlite
      .prepare(
        "INSERT INTO tasks (id, project_id, request_text, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("eski", projectId, "eski görev", "kapandi", now, now);
    const oldCols = (
      old.sqlite.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]
    ).map((c) => c.name);
    expect(oldCols).not.toContain("fast_path");
    old.sqlite.close();

    // Güncel klasörle yeniden aç: 0006 ve sonrası uygulanır
    const { db, sqlite } = openDatabase({ path, migrationsFolder: defaultMigrationsFolder() });
    const rows = db.select().from(tasks).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "eski",
      status: "kapandi",
      fastPath: false,
      fastPathExitReason: null,
    });
    sqlite.close();

    // Ham SQL ile de doğrula: NOT NULL DEFAULT 0
    const raw = new Database(path, { readonly: true });
    const cols = raw.prepare("PRAGMA table_info(tasks)").all() as {
      name: string;
      notnull: number;
      dflt_value: string | null;
    }[];
    const fp = cols.find((c) => c.name === "fast_path");
    const reason = cols.find((c) => c.name === "fast_path_exit_reason");
    expect(fp?.notnull).toBe(1);
    expect(reason?.notnull).toBe(0);
    expect(raw.prepare("SELECT fast_path FROM tasks WHERE id = 'eski'").get()).toEqual({
      fast_path: 0,
    });
    raw.close();
  });
});

// 0007_ornek-proje: robot-projesi projesinin görünen adı "Sample Robotics"; başka hiçbir şey değişmez
describe("migrasyon 0007_ornek-proje", () => {
  let dir: string;
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("eski adlı canlı DB kopyasında yalnızca robot-projesi satırının adını günceller", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const path = join(dir, "test.db");
    const old = openDatabase({ path, migrationsFolder: migrationsUpTo(dir, "0006_hizli_yol") });
    // Canlı DB'deki eski kayıt (seed artık yeni adı yazdığı için ham SQL ile)
    const now = new Date().toISOString();
    const insertProject = old.sqlite.prepare(
      "INSERT INTO projects (id, slug, name, category, priority, repo_path, accent_color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const repoPath = "C:\\Workspace\\projeler\\robot-projesi";
    insertProject.run("p1", "robot-projesi", "Robot Kolu", "aktif", 1, repoPath, "blue", now);
    insertProject.run(
      "p2",
      "workspace",
      "Workspace",
      "aktif",
      2,
      "C:\\Workspace\\sistem",
      "green",
      now,
    );
    old.sqlite
      .prepare(
        "INSERT INTO tasks (id, project_id, title, request_text, status, branch, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        "t1",
        "p1",
        "Robot Kolu tork hesabı",
        "Robot Kolu için tork",
        "kapandi",
        "ws/t1-robot-projesi",
        now,
        now,
      );
    old.sqlite.close();

    // Güncel klasörle yeniden aç (koordinatör açılışı gibi): 0007 uygulanır, ardından seed
    const { db, sqlite } = openDatabase({ path, migrationsFolder: defaultMigrationsFolder() });
    const result = seed(db, { workspaceRoot: "C:\\Workspace" });
    expect(result.projects).toBe(0);

    const rows = db.select().from(projects).all();
    expect(rows).toHaveLength(2);
    expect(rows.find((p) => p.id === "p1")).toMatchObject({
      slug: "robot-projesi",
      name: "Sample Robotics",
      repoPath,
      category: "aktif",
      priority: 1,
      accentColor: "blue",
      createdAt: now,
    });
    // 0007 dokunmaz; eski varsayılan adı seed Mensyn'e çeker (ürün adı değişimi, 2026-12-06)
    expect(rows.find((p) => p.id === "p2")).toMatchObject({ slug: "workspace", name: "Mensyn" });

    // Geçmiş görev kaydı aynı kalır
    expect(db.select().from(tasks).get()).toMatchObject({
      id: "t1",
      projectId: "p1",
      title: "Robot Kolu tork hesabı",
      requestText: "Robot Kolu için tork",
      branch: "ws/t1-robot-projesi",
    });
    sqlite.close();
  });

  it("boş DB'de migrasyon satır bulmaz; seed projeyi yeni adla ekler", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    expect(db.select().from(projects).all()).toHaveLength(0);
    seed(db, { workspaceRoot: "C:\\Workspace" });
    expect(db.select().from(projects).get()).toMatchObject({
      slug: "robot-projesi",
      name: "Sample Robotics",
    });
    sqlite.close();
  });
});
