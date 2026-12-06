import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, projects } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { PATCH } from "./route";

describe("PATCH /api/projects/[slug]", () => {
  let dir: string;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-proje-ad-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db.insert(projects)
      .values({
        slug: "oyun-projesi",
        name: "Yeni Roblox Oyunu",
        category: "aktif",
        repoPath: "C:\\p",
      })
      .run();
    globalThis.__workspaceDb = db;
    close = () => sqlite.close();
  });
  afterEach(() => {
    globalThis.__workspaceDb = undefined;
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const request = (slug: string, body: unknown) =>
    PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify(body) }), {
      params: Promise.resolve({ slug }),
    });

  it("görünen adı değiştirir, slug aynı kalır", async () => {
    const res = await request("oyun-projesi", { name: "  Cargo Drop " });
    expect(res.status).toBe(200);
    const p = globalThis.__workspaceDb!.select().from(projects).get()!;
    expect([p.slug, p.name]).toEqual(["oyun-projesi", "Cargo Drop"]);
  });

  it("boş adı ve olmayan projeyi reddeder", async () => {
    expect((await request("oyun-projesi", { name: "  " })).status).toBe(400);
    expect((await request("yok", { name: "X" })).status).toBe(404);
  });
});
