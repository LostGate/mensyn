import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { approvals, openDatabase, projects, seed, tasks } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { StaleTaskError, createApproval, expireStaleLimitApprovals, transitionTask } from "./tasks";

describe("expireStaleLimitApprovals", () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-tasks-"));
  const { db, sqlite } = openDatabase({
    path: join(dir, "t.db"),
    migrationsFolder: defaultMigrationsFolder(),
  });
  afterAll(() => {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("yalnızca görevin bekleyen sınır onaylarını geçersiz sayar", () => {
    seed(db, { workspaceRoot: "C:\\Workspace" });
    const project = db.select().from(projects).get()!;
    for (const id of ["a", "b"]) {
      db.insert(tasks)
        .values({ id, projectId: project.id, requestText: "x", status: "yurutme" })
        .run();
    }
    createApproval(db, "a", "sinir", "git push");
    createApproval(db, "a", "sinir", "git push");
    createApproval(db, "a", "teslim", "teslim");
    createApproval(db, "b", "sinir", "git push");

    expect(expireStaleLimitApprovals(db, "a")).toBe(2);
    const rows = db.select().from(approvals).all();
    const status = (task: string, kind: string) =>
      rows.filter((r) => r.taskId === task && r.kind === kind).map((r) => r.status);
    expect(status("a", "sinir")).toEqual(["reddedildi", "reddedildi"]);
    expect(status("a", "teslim")).toEqual(["bekliyor"]);
    expect(status("b", "sinir")).toEqual(["bekliyor"]);
    expect(expireStaleLimitApprovals(db, "a")).toBe(0);
  });
});

describe("transitionTask", () => {
  const dir = mkdtempSync(join(tmpdir(), "ws-stale-"));
  const { db, sqlite } = openDatabase({
    path: join(dir, "t.db"),
    migrationsFolder: defaultMigrationsFolder(),
  });
  afterAll(() => {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("görev bu arada değiştiyse eski bilgiyle yazmaz", () => {
    seed(db, { workspaceRoot: "C:/Workspace" });
    const project = db.select().from(projects).get()!;
    db.insert(tasks)
      .values({ id: "s", projectId: project.id, requestText: "x", status: "netlestirme" })
      .run();
    const snapshot = db.select().from(tasks).get()!;
    // Direktör duraklattı
    transitionTask(db, snapshot, "duraklatildi");
    // Netleştirme çağrısı eski kopyayla ilerletmeye çalışır
    expect(() => transitionTask(db, snapshot, "planlama")).toThrow(StaleTaskError);
    expect(db.select().from(tasks).get()!.status).toBe("duraklatildi");
  });
});
