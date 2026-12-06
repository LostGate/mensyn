import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import pino from "pino";
import { afterAll, describe, expect, it } from "vitest";
import { openDatabase, projects, roleStatus, seed, taskEvents, tasks } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Env } from "@workspace/shared";
import { createQuestion } from "../db/tasks";
import { hasActiveWork } from "../power";
import type { Context } from "./context";
import { recoverOnStartup } from "./recovery";

describe("yeniden başlatma ve etkin iş", () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-rec-"));
  const { db, sqlite } = openDatabase({
    path: join(dir, "t.db"),
    migrationsFolder: defaultMigrationsFolder(),
  });
  const ctx: Context = {
    db,
    env: {
      WORKSPACE_ROOT: dir,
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
    } satisfies Env,
    log: pino({ level: "silent" }),
  };
  seed(db, { workspaceRoot: dir });
  const projectId = db.select().from(projects).get()!.id;
  afterAll(() => {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("açılışta kalıntı rol durumlarını sıfırlar ve süren görevlere not düşer", () => {
    db.insert(tasks).values({ id: "y", projectId, requestText: "x", status: "yurutme" }).run();
    db.insert(tasks).values({ id: "k", projectId, requestText: "x", status: "karar" }).run();
    db.update(roleStatus)
      .set({ status: "calisiyor", taskId: "y", currentStep: "adım" })
      .where(eq(roleStatus.role, "software_engineer"))
      .run();

    const report = recoverOnStartup(ctx);
    expect(report.resumed.map((t) => t.id)).toEqual(["y"]);
    const roles = db.select().from(roleStatus).all();
    expect(roles.filter((r) => r.status === "calisiyor")).toHaveLength(0);
    expect(roles.some((r) => r.status === "erisilemez")).toBe(true); // aktif olmayanlar korunur
    expect(
      db
        .select()
        .from(taskEvents)
        .all()
        .some((e) => e.taskId === "y"),
    ).toBe(true);
  });

  it("uyku engelleme yalnızca fiilen iş varken gerekir", () => {
    db.delete(taskEvents).run();
    db.delete(tasks).run();
    expect(hasActiveWork(db)).toBe(false);

    db.insert(tasks).values({ id: "q", projectId, requestText: "x", status: "netlestirme" }).run();
    expect(hasActiveWork(db)).toBe(true); // netleştirme sürüyor
    createQuestion(db, "q", "Hangisi?", [], true);
    expect(hasActiveWork(db)).toBe(false); // Direktör'ün cevabını bekliyor

    db.insert(tasks).values({ id: "p", projectId, requestText: "x", status: "plan_onayi" }).run();
    expect(hasActiveWork(db)).toBe(false);
    db.insert(tasks).values({ id: "r", projectId, requestText: "x", status: "kuyruk" }).run();
    expect(hasActiveWork(db)).toBe(true);
  });
});
