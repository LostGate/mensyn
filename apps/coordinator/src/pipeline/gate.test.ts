// İzin kapısı: sınır dışı işlem `sinir` onayı yaratır ve Direktör kararına kadar bekler (model gerekmez).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  approvals,
  openDatabase,
  projects,
  roleStatus,
  seed,
  taskEvents,
  tasks,
  type Db,
  type Task,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Env } from "@workspace/shared";
import pino from "pino";
import type { Context } from "./context";
import { createPermissionGate } from "./gate";

describe("izin kapısı", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let ctx: Context;
  let task: Task;
  const worktree = "C:\\Workspace\\veri\\worktrees\\test";

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-gate-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    seed(db, { workspaceRoot: "C:\\Workspace" });
    const project = db.select().from(projects).get()!;
    db.insert(tasks)
      .values({
        id: "t1",
        projectId: project.id,
        requestText: "x",
        status: "yurutme",
        title: "Test",
      })
      .run();
    task = db.select().from(tasks).where(eq(tasks.id, "t1")).get()!;
    const env = {
      WORKSPACE_ROOT: "C:\\Workspace",
      DB_PATH: join(dir, "t.db"),
      WORKTREE_DIR: dir,
      LOG_DIR: dir,
      WEB_PORT: 4100,
      CLAUDE_AUTH: "subscription",
      MODEL_COORDINATOR: "",
      MODEL_WORKER: "",
      MAX_PARALLEL_TASKS: 2,
      QA_MAX_ATTEMPTS: 2,
      QUIET_HOURS: "00:00-08:00",
    } satisfies Env;
    ctx = { db, env, log: pino({ level: "silent" }) };
  });

  afterAll(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("izinli araç doğrudan geçer, yasak araç reddedilir", async () => {
    const gate = createPermissionGate(ctx, task, "software_engineer", worktree);
    const ok = await gate("Edit", { file_path: `${worktree}\\a.ts` }, new AbortController().signal);
    expect(ok.behavior).toBe("allow");
    const no = await gate("Bash", { command: "git push --force" }, new AbortController().signal);
    expect(no.behavior).toBe("deny");
    expect(db.select().from(approvals).all()).toHaveLength(0);
  });

  it("silme komutu sinir onayı yaratır; onaylanınca izin verir", async () => {
    const gate = createPermissionGate(ctx, task, "software_engineer", worktree);
    const pending = gate("Bash", { command: "npm publish" }, new AbortController().signal);

    // onay satırı oluşana kadar bekle
    let row = db.select().from(approvals).get();
    for (let i = 0; i < 20 && !row; i++) {
      await new Promise((r) => setTimeout(r, 50));
      row = db.select().from(approvals).get();
    }
    expect(row?.kind).toBe("sinir");
    expect(row?.status).toBe("bekliyor");
    expect((row?.requestedAction as { tool: string }).tool).toBe("Bash");
    expect(
      db.select().from(roleStatus).where(eq(roleStatus.role, "software_engineer")).get()?.status,
    ).toBe("bekliyor");

    db.update(approvals)
      .set({ status: "onaylandi", decidedAt: new Date().toISOString() })
      .where(eq(approvals.id, row!.id))
      .run();
    const result = await pending;
    expect(result.behavior).toBe("allow");
    expect(
      db.select().from(roleStatus).where(eq(roleStatus.role, "software_engineer")).get()?.status,
    ).toBe("calisiyor");
  }, 60_000);

  it("reddedilince deny döner ve gerekçe olaya yazılır", async () => {
    const gate = createPermissionGate(ctx, task, "software_engineer", worktree);
    const pending = gate("Bash", { command: "git push origin ws/x" }, new AbortController().signal);
    let row = db
      .select()
      .from(approvals)
      .all()
      .find((a) => a.status === "bekliyor");
    for (let i = 0; i < 20 && !row; i++) {
      await new Promise((r) => setTimeout(r, 50));
      row = db
        .select()
        .from(approvals)
        .all()
        .find((a) => a.status === "bekliyor");
    }
    db.update(approvals)
      .set({
        status: "reddedildi",
        decisionNote: "henüz değil",
        decidedAt: new Date().toISOString(),
      })
      .where(eq(approvals.id, row!.id))
      .run();
    const result = await pending;
    expect(result.behavior).toBe("deny");
    const events = db
      .select()
      .from(taskEvents)
      .all()
      .map((e) => e.message);
    expect(events.some((m) => m.includes("Director denied") && m.includes("henüz değil"))).toBe(
      true,
    );
  }, 60_000);

  it("iptal sinyali beklemeyi kırar", async () => {
    const gate = createPermissionGate(ctx, task, "software_engineer", worktree);
    const abort = new AbortController();
    const pending = gate("Bash", { command: "rm -rf C:\\Windows\\Temp\\x" }, abort.signal);
    await new Promise((r) => setTimeout(r, 100));
    abort.abort();
    const result = await pending;
    expect(result.behavior).toBe("deny");
  }, 60_000);
});
