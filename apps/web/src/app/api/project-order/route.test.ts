import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, projects, projectOrderRead } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { getProjects } from "@/lib/queries";
import { PUT } from "./route";

describe("PUT /api/project-order", () => {
  let dir: string;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-proje-sira-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const add = (slug: string, priority: number) =>
      db
        .insert(projects)
        .values({ slug, name: slug, category: "aktif", priority, repoPath: "C:\p" })
        .run();
    add("robot-projesi", 1);
    add("workspace", 2);
    add("cargo", 3);
    globalThis.__workspaceDb = db;
    close = () => sqlite.close();
  });
  afterEach(() => {
    globalThis.__workspaceDb = undefined;
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const request = (body: unknown) =>
    PUT(new Request("http://x", { method: "PUT", body: JSON.stringify(body) }));

  it("sırayı kaydeder; kenar çubuğu listesi yeni sırayla gelir ve öncelik aynı sıraya eşitlenir (tek sıra)", async () => {
    expect(getProjects().map((p) => p.slug)).toEqual(["robot-projesi", "workspace", "cargo"]);
    const res = await request({ slugs: ["cargo", "robot-projesi", "workspace"] });
    expect(res.status).toBe(200);
    expect(getProjects().map((p) => p.slug)).toEqual(["cargo", "robot-projesi", "workspace"]);
    const priority = globalThis.__workspaceDb!.select().from(projects).all();
    expect(Object.fromEntries(priority.map((p) => [p.slug, p.priority]))).toEqual({
      cargo: 1,
      "robot-projesi": 2,
      workspace: 3,
    });
  });

  it("bilinmeyenleri atar, eksik projeleri sona ekler", async () => {
    await request({ slugs: ["yok", "cargo"] });
    expect(projectOrderRead(globalThis.__workspaceDb!)).toEqual([
      "cargo",
      "robot-projesi",
      "workspace",
    ]);
  });

  it("geçersiz gövdeyi reddeder", async () => {
    expect((await request({ slugs: "x" })).status).toBe(400);
    expect((await request(null)).status).toBe(400);
  });
});
