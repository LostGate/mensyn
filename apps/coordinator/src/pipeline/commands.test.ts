// Direktör müdahaleleri (M6): model çağrısı olmadan, geçici veritabanı ve git deposuyla.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  approvals,
  openDatabase,
  projects,
  questions,
  taskCommands,
  taskEvents,
  tasks,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Env, TaskCommandKind, TaskStatus } from "@workspace/shared";
import { createApproval, createQuestion, directivesText } from "../db/tasks";
import { createWorktree, git } from "../git/worktree";
import { processCommands } from "./commands";
import type { Context } from "./context";
import { isRunning, launch } from "./runner";

interface Fixture {
  dir: string;
  repo: string;
  db: Db;
  ctx: Context;
  close: () => void;
}

async function setup(): Promise<Fixture> {
  const dir = mkdtempSync(join(tmpdir(), "ws-cmd-"));
  const repo = join(dir, "repo");
  await git(["init", "-b", "main", repo], dir);
  await git(["config", "user.name", "Test"], repo);
  await git(["config", "user.email", "t@example.com"], repo);
  await git(["config", "commit.gpgsign", "false"], repo);
  writeFileSync(join(repo, "README.md"), "# x\n");
  await git(["add", "-A"], repo);
  await git(["commit", "-q", "-m", "init"], repo);
  const opened = openDatabase({
    path: join(dir, "t.db"),
    migrationsFolder: defaultMigrationsFolder(),
  });
  opened.db
    .insert(projects)
    .values({ id: "p", slug: "p", name: "P", category: "aktif", priority: 1, repoPath: repo })
    .run();
  const env = {
    WORKSPACE_ROOT: dir,
    DB_PATH: join(dir, "t.db"),
    WORKTREE_DIR: join(dir, "wt"),
    LOG_DIR: dir,
    WEB_PORT: 4100,
    CLAUDE_AUTH: "subscription",
    MODEL_COORDINATOR: "",
    MODEL_WORKER: "",
    MAX_PARALLEL_TASKS: 2,
    QA_MAX_ATTEMPTS: 2,
    QUIET_HOURS: "00:00-08:00",
  } satisfies Env;
  return {
    dir,
    repo,
    db: opened.db,
    ctx: { db: opened.db, env, log: pino({ level: "silent" }) },
    close: () => opened.sqlite.close(),
  };
}

const plan = [
  { step: 1, role: "software_engineer" as const, description: "x", estimatedMinutes: 5 },
];

function addTask(
  f: Fixture,
  id: string,
  status: TaskStatus,
  extra: Partial<typeof tasks.$inferInsert> = {},
) {
  f.db
    .insert(tasks)
    .values({ id, projectId: "p", requestText: "x", title: "T", status, ...extra })
    .run();
}

function command(f: Fixture, taskId: string, kind: TaskCommandKind, text?: string) {
  f.db
    .insert(taskCommands)
    .values({ taskId, kind, text: text ?? null })
    .run();
}

const status = (f: Fixture, id: string) => f.db.select().from(tasks).where(eq(tasks.id, id)).get()!;
const lastCommand = (f: Fixture) => f.db.select().from(taskCommands).all().at(-1)!;

describe("Direktör komutları", () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("duraklat → devam: görev kaldığı duruma döner", async () => {
    addTask(f, "a", "kuyruk", { plan });
    command(f, "a", "duraklat");
    await processCommands(f.ctx);
    expect(status(f, "a")).toMatchObject({ status: "duraklatildi", resumeStatus: "kuyruk" });
    expect(lastCommand(f).status).toBe("uygulandi");

    command(f, "a", "devam");
    await processCommands(f.ctx);
    expect(status(f, "a")).toMatchObject({ status: "kuyruk", resumeStatus: null });
  });

  it("süren işi duraklatmak onu durdurur ve hata 'engellendi' sayılmaz", async () => {
    addTask(f, "b", "yurutme", { plan });
    let failed = false;
    launch(
      "b",
      "p",
      (abort) =>
        new Promise<void>((_, reject) =>
          abort.signal.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
      () => {
        failed = true;
      },
    );
    expect(isRunning("b")).toBe(true);
    command(f, "b", "duraklat");
    await processCommands(f.ctx);
    await new Promise((r) => setTimeout(r, 20));
    expect(isRunning("b")).toBe(false);
    expect(failed).toBe(false);
    expect(status(f, "b").status).toBe("duraklatildi");
  });

  it("yönlendir: duraklatılmış görevi talimatla sürdürür, talimat istemlere girer", async () => {
    addTask(f, "c", "duraklatildi", { plan, resumeStatus: "yurutme", worktreePath: "x" });
    command(f, "c", "yonlendir", "Testleri de yaz");
    await processCommands(f.ctx);
    expect(status(f, "c").status).toBe("yurutme");
    expect(directivesText(f.db, "c")).toContain("Testleri de yaz");
    expect(directivesText(f.db, "c")).toContain("take priority");
  });

  it("yönlendir: KG sırasında düzeltme turuna döner", async () => {
    addTask(f, "d", "kalite_kontrol", {
      plan,
      progress: { completedSteps: [1], stepResults: [], qaRound: 1, qaIssues: [], fixDone: false },
    });
    command(f, "d", "yonlendir", "Başlığı değiştir");
    await processCommands(f.ctx);
    const t = status(f, "d");
    expect(t.status).toBe("yurutme");
    expect(t.progress?.qaIssues[0]?.description).toContain("Başlığı değiştir");
  });

  it("yönlendir: kararı bekleyen görevde reddedilir (onay kartından revize edilir)", async () => {
    addTask(f, "e", "karar", { plan });
    command(f, "e", "yonlendir", "x");
    await processCommands(f.ctx);
    expect(lastCommand(f)).toMatchObject({ status: "reddedildi" });
    expect(status(f, "e").status).toBe("karar");
  });

  it("iptal: dal ve worktree silinir, bekleyen onay ve sorular kapanır", async () => {
    addTask(f, "g", "yurutme", { plan });
    const wt = await createWorktree({
      repoPath: f.repo,
      worktreeDir: f.ctx.env.WORKTREE_DIR,
      taskId: "g",
      title: "T",
    });
    f.db
      .update(tasks)
      .set({ branch: wt.branch, worktreePath: wt.path })
      .where(eq(tasks.id, "g"))
      .run();
    mkdirSync(join(wt.path, "docs"));
    writeFileSync(join(wt.path, "docs", "a.md"), "x");
    createApproval(f.db, "g", "sinir", "git push");
    createQuestion(f.db, "g", "Soru?", [], false);

    command(f, "g", "iptal");
    await processCommands(f.ctx);
    const t = status(f, "g");
    expect(t.status).toBe("iptal");
    expect(t.worktreePath).toBeNull();
    expect(existsSync(wt.path)).toBe(false);
    expect(await git(["branch", "--list", "ws/*"], f.repo)).toBe("");
    expect(f.db.select().from(approvals).get()?.status).toBe("reddedildi");
    expect(f.db.select().from(questions).get()?.status).toBe("cevaplandi");
  });

  it("yeniden dene: engellenen görev uygun duruma döner, hata temizlenir", async () => {
    addTask(f, "h", "engellendi", { plan, error: "araç hatası" });
    command(f, "h", "yeniden_dene");
    await processCommands(f.ctx);
    expect(status(f, "h")).toMatchObject({ status: "kuyruk", error: null });
  });

  it("yeniden dene: onaylanmış ama birleştirilememiş teslim karara döner", async () => {
    addTask(f, "i", "engellendi", { plan, worktreePath: "x" });
    const id = createApproval(f.db, "i", "teslim", "s");
    f.db
      .update(approvals)
      .set({ status: "onaylandi", decidedAt: new Date().toISOString() })
      .where(eq(approvals.id, id))
      .run();
    command(f, "i", "yeniden_dene");
    await processCommands(f.ctx);
    expect(status(f, "i").status).toBe("karar");
  });

  it("geçersiz komutlar reddedilir ve gerekçesi yazılır", async () => {
    addTask(f, "j", "kapandi");
    command(f, "j", "duraklat");
    await processCommands(f.ctx);
    expect(lastCommand(f)).toMatchObject({ status: "reddedildi" });
    expect(lastCommand(f).note).toContain("cannot be paused");
    command(f, "j", "iptal");
    await processCommands(f.ctx);
    expect(lastCommand(f).status).toBe("reddedildi");
  });
  it("boyut: plan hazırsa yeniden planlanır, bekleyen plan onayı düşer", async () => {
    addTask(f, "k", "plan_onayi", { plan, size: "buyuk" });
    const id = createApproval(f.db, "k", "plan", "s");
    command(f, "k", "boyut", "orta");
    await processCommands(f.ctx);
    expect(status(f, "k")).toMatchObject({ status: "planlama", size: "orta", plan: null });
    expect(status(f, "k").sizeReason).toContain("Director changed it manually");
    expect(f.db.select().from(approvals).where(eq(approvals.id, id)).get()?.status).toBe(
      "reddedildi",
    );
  });

  it("boyut: küçük hızlı yolu açar; duraklatılmış görev devamda yeniden planlanır", async () => {
    addTask(f, "l", "duraklatildi", { plan, size: "orta", resumeStatus: "kuyruk" });
    command(f, "l", "boyut", "kucuk");
    await processCommands(f.ctx);
    expect(status(f, "l")).toMatchObject({
      status: "duraklatildi",
      size: "kucuk",
      fastPath: true,
      resumeStatus: "planlama",
    });
  });

  it("boyut: yürütme başladıysa veya değer geçersizse reddedilir", async () => {
    addTask(f, "m", "yurutme", { plan, size: "orta" });
    command(f, "m", "boyut", "kucuk");
    await processCommands(f.ctx);
    expect(lastCommand(f)).toMatchObject({ status: "reddedildi" });
    addTask(f, "n", "kuyruk", { plan, size: "orta" });
    command(f, "n", "boyut", "dev");
    await processCommands(f.ctx);
    expect(lastCommand(f)).toMatchObject({ status: "reddedildi" });
    expect(status(f, "n").size).toBe("orta");
  });
  it("revize: karar bekleyen teslimin onayı revizeye döner", async () => {
    addTask(f, "r1", "karar", { plan });
    const id = createApproval(f.db, "r1", "teslim", "s");
    command(f, "r1", "revize", "Başlığı düzelt");
    await processCommands(f.ctx);
    expect(f.db.select().from(approvals).where(eq(approvals.id, id)).get()).toMatchObject({
      status: "revize",
      decisionNote: "Başlığı düzelt",
    });
  });

  it("revize: birleştirilmiş iş aynı görevde düzeltme turuna açılır", async () => {
    addTask(f, "r2", "kapandi", {
      plan,
      completedAt: new Date().toISOString(),
      progress: { completedSteps: [1], stepResults: [], qaRound: 2, qaIssues: [], fixDone: true },
    });
    f.db
      .insert(taskEvents)
      .values({ taskId: "r2", kind: "eylem", message: "birleşti", data: { mergeSha: "abc" } })
      .run();
    command(f, "r2", "revize", "Bir paragraf daha ekle");
    await processCommands(f.ctx);
    const t = status(f, "r2");
    expect(t).toMatchObject({ status: "yurutme", completedAt: null });
    expect(t.progress).toMatchObject({ fixDone: false, qaRound: 0, completedSteps: [1] });
    expect(t.progress?.qaIssues[0]?.description).toContain("Bir paragraf daha ekle");
  });

  it("revize: birleşmemiş, geri alınmış veya eski iş reddedilir", async () => {
    const old = new Date(Date.now() - 8 * 86_400_000).toISOString();
    addTask(f, "r3", "kapandi", { plan, completedAt: new Date().toISOString() });
    addTask(f, "r4", "kapandi", { plan, completedAt: new Date().toISOString() });
    addTask(f, "r5", "kapandi", { plan, completedAt: old });
    f.db
      .insert(taskEvents)
      .values([
        { taskId: "r4", kind: "eylem", message: "birleşti", data: { mergeSha: "a" } },
        { taskId: "r4", kind: "eylem", message: "geri alındı", data: { revertSha: "b" } },
        { taskId: "r5", kind: "eylem", message: "birleşti", data: { mergeSha: "c" } },
      ])
      .run();
    for (const [id, why] of [
      ["r3", "not merged"],
      ["r4", "was reverted"],
      ["r5", "days have passed"],
    ] as const) {
      command(f, id, "revize", "x");
      await processCommands(f.ctx);
      expect(lastCommand(f)).toMatchObject({ status: "reddedildi" });
      expect(lastCommand(f).note).toContain(why);
      expect(status(f, id).status).toBe("kapandi");
    }
  });

  it("revize: süren görevde talimat olarak eklenir", async () => {
    addTask(f, "r6", "kuyruk", { plan });
    command(f, "r6", "revize", "Şunu da ekle");
    await processCommands(f.ctx);
    expect(lastCommand(f).status).toBe("uygulandi");
    expect(directivesText(f.db, "r6")).toContain("Şunu da ekle");
    expect(
      f.db
        .select()
        .from(taskEvents)
        .where(eq(taskEvents.taskId, "r6"))
        .all()
        .some((e) => e.message === "Instruction: Şunu da ekle"),
    ).toBe(true);
  });
});
