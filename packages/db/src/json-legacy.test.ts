import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { openDatabase, type Db } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { approvals, projects, tasks } from "./schema";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "json-legacy-"));
  const o = openDatabase({ path: join(dir, "t.db"), migrationsFolder: defaultMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

describe("approvals.previews legacy fields", () => {
  it("reads old file entries (ad/boyut) with new keys and leaves string file lists alone", () => {
    db.insert(projects)
      .values({ id: "p", slug: "p", name: "P", category: "aktif", repoPath: "x" })
      .run();
    db.insert(tasks).values({ id: "t", projectId: "p", requestText: "r" }).run();
    const previews = [
      { type: "dosyalar", files: [{ ad: "a.png", boyut: 12 }] },
      { type: "diff", files: ["src/x.ts"], stat: "1" },
    ];
    db.run(
      sql`insert into approvals (id, task_id, kind, status, summary, previews, created_at) values ('a', 't', 'teslim', 'bekliyor', 's', ${JSON.stringify(previews)}, '2026-12-01T00:00:00Z')`,
    );
    const row = db.select().from(approvals).where(eq(approvals.id, "a")).get()!;
    expect(row.previews).toEqual([
      { type: "dosyalar", files: [{ name: "a.png", size: 12 }] },
      { type: "diff", files: ["src/x.ts"], stat: "1" },
    ]);
  });
});
