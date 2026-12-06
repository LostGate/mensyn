import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { projectRemove } from "./proje-kaldir";
import { approvalCards, projects, queueItems, chatItems, taskEvents, tasks } from "./schema";

describe("projeKaldir", () => {
  let dir: string;
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("projeyi ve bağlı satırları siler, benzer adlı projeye dokunmaz", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const add = (slug: string) =>
      db
        .insert(projects)
        .values({ slug, name: slug, category: "aktif", repoPath: `C:\\p\\${slug}` })
        .returning()
        .get();
    const old = add("eski-oyun");
    const newValue = add("oyun-projesi");
    for (const p of [old, newValue]) {
      const t = db.insert(tasks).values({ projectId: p.id, requestText: "x" }).returning().get();
      db.insert(taskEvents)
        .values({ taskId: t.id, kind: "olustu" as never, message: "x" })
        .run();
      db.insert(queueItems)
        .values({ no: p === old ? 1 : 2, text: "x", projectId: p.slug, position: 1 })
        .run();
      db.insert(chatItems)
        .values({ itemId: p.slug, kind: "metin", data: "{}", project: p.slug })
        .run();
      db.insert(approvalCards)
        .values({ no: p === old ? 1 : 2, title: "b", summary: "o", project: p.slug })
        .run();
    }

    const result = projectRemove(db, "eski-oyun");
    expect(result).toEqual({
      task_events: 1,
      tasks: 1,
      queue_items: 1,
      sohbet_ogeleri: 1,
      onay_kartlari: 1,
      projects: 1,
    });
    expect(
      db
        .select()
        .from(projects)
        .all()
        .map((p) => p.slug),
    ).toEqual(["oyun-projesi"]);
    for (const t of [tasks, taskEvents, queueItems, chatItems, approvalCards]) {
      expect(db.select().from(t).all()).toHaveLength(1);
    }
    expect(projectRemove(db, "eski-oyun")).toBeNull();
    sqlite.close();
  });
});
