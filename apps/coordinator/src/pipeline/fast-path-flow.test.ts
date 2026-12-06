// Hızlı yol akışı uçtan uca (model yok): tek adımlık plan, 2. kapı (diff denetimi), deneme ortamı
// istisnası; kritik onay, otomatik teslim ve Geri al'ın hızlı yol görevinde de aynı çalıştığı.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { desc, eq } from "drizzle-orm";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  approvals,
  openDatabase,
  projects,
  taskCommands,
  taskEvents,
  tasks,
  type Db,
  type Task,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Env } from "@workspace/shared";
import type * as ClientModule from "../claude/client";
import { commitAll, createWorktree, git } from "../git/worktree";
import { createApproval, transitionTask } from "../db/tasks";
import type { Context } from "./context";
import { processCommands } from "./commands";
import { applyDeliveryDecision } from "./decide";
import { deliverTask } from "./deliver";
import { applyFastPathDiffGate } from "./execute";
import { planTask } from "./plan";
import { skipStagingForFastPath } from "./qa";

// Hızlı yol planlaması modeli hiç çağırmamalı; çağırırsa test düşer.
vi.mock("../claude/client", async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return {
    ...actual,
    runStructured: vi.fn(() => {
      throw new Error("Hızlı yolda model çağrısı beklenmiyordu");
    }),
  };
});

interface Fixture {
  dir: string;
  repo: string;
  db: Db;
  ctx: Context;
  close: () => void;
}

async function setup(): Promise<Fixture> {
  const dir = mkdtempSync(join(tmpdir(), "ws-fast-"));
  const repo = join(dir, "repo");
  const remote = join(dir, "remote.git");
  await git(["init", "--bare", "-b", "main", remote], dir);
  await git(["init", "-b", "main", repo], dir);
  for (const [k, v] of [
    ["user.name", "Test"],
    ["user.email", "test@example.com"],
    ["commit.gpgsign", "false"],
  ] as const) {
    await git(["config", k, v], repo);
  }
  mkdirSync(join(repo, ".memory"));
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "README.md"), "# Test\n");
  writeFileSync(join(repo, "docs", "kullanim.md"), "# Kullanım\n\nBir iki satr.\n");
  writeFileSync(join(repo, ".memory", "status.md"), "# Durum\n\n## Aşamalar\n- x\n");
  writeFileSync(join(repo, ".memory", "decisions.md"), "# Kararlar\n");
  await git(["add", "-A"], repo);
  await git(["commit", "-q", "-m", "init"], repo);
  await git(["remote", "add", "origin", remote], repo);
  await git(["push", "-q", "-u", "origin", "main"], repo);

  const opened = openDatabase({
    path: join(dir, "t.db"),
    migrationsFolder: defaultMigrationsFolder(),
  });
  const db = opened.db;
  db.insert(projects)
    .values({
      id: "p1",
      slug: "test",
      name: "Test",
      category: "aktif",
      priority: 1,
      repoPath: repo,
    })
    .run();
  const env = {
    WORKSPACE_ROOT: dir,
    DB_PATH: join(dir, "t.db"),
    WORKTREE_DIR: join(dir, "worktrees"),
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
    db,
    ctx: {
      db,
      env,
      log: pino({ level: "silent" }),
      autoDelivery: false,
      directorSummary: false,
      // Varsayılan: başka proje. Workspace'in kendi deposu testlerinde repo verilir.
      selfRoot: join(dir, "baska"),
      selfUpdate: () => {},
    },
    close: () => opened.sqlite.close(),
  };
}

const get = (f: Fixture, id: string) => f.db.select().from(tasks).where(eq(tasks.id, id)).get()!;
const events = (f: Fixture, id: string) =>
  f.db
    .select()
    .from(taskEvents)
    .where(eq(taskEvents.taskId, id))
    .all()
    .map((e) => e.message);

/** Yürütmesi bitmiş (dalda commit'lenmiş) bir hızlı yol görevi; `write` worktree'yi değiştirir. */
async function executedFastTask(
  f: Fixture,
  id: string,
  write: (wt: string) => void,
  fastPath = true,
): Promise<Task> {
  const title = "Yazım düzeltmesi";
  f.db
    .insert(tasks)
    .values({
      id,
      projectId: "p1",
      requestText: "docs/kullanim.md içindeki yazım hatasını düzelt",
      title,
      size: "kucuk",
      status: "yurutme",
      fastPath,
      plan: [{ step: 1, role: "software_engineer", description: "düzelt", estimatedMinutes: 5 }],
      progress: {
        completedSteps: [1],
        stepResults: [{ step: 1, summary: "Düzeltildi", filesChanged: [], decisions: [] }],
        qaRound: 0,
        qaIssues: [],
        fixDone: false,
      },
    })
    .run();
  const wt = await createWorktree({
    repoPath: f.repo,
    worktreeDir: f.ctx.env.WORKTREE_DIR,
    taskId: id,
    title,
  });
  f.db
    .update(tasks)
    .set({ branch: wt.branch, worktreePath: wt.path })
    .where(eq(tasks.id, id))
    .run();
  write(wt.path);
  await commitAll(wt.path, "ws: change");
  return get(f, id);
}

function put(wt: string, rel: string, content: string) {
  mkdirSync(dirname(join(wt, rel)), { recursive: true });
  writeFileSync(join(wt, rel), content);
}

const fixTypo = (wt: string) => put(wt, "docs/kullanim.md", "# Kullanım\n\nBir iki satır.\n");

/** 2. kapı → kalite_kontrol → teslim; KG geçmiş sayılır (model yok). */
async function gateAndDeliver(f: Fixture, id: string) {
  const t = get(f, id);
  await applyFastPathDiffGate(f.ctx, id, { repoPath: f.repo }, t.worktreePath!);
  const qa = transitionTask(f.db, get(f, id), "kalite_kontrol");
  const delivered = transitionTask(f.db, qa, "teslim");
  await deliverTask(f.ctx, delivered, null);
}

describe("hızlı yol: tek adımlık plan", () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("planlama çağrısı yapılmaz; tek işçili plan yazılır ve kuyruğa geçilir", async () => {
    f.db
      .insert(tasks)
      .values({
        id: "t-plan",
        projectId: "p1",
        requestText: "docs/kullanim.md yazım düzeltmesi",
        title: "Yazım düzeltmesi",
        summary: "Tek dosyada yazım hatası",
        size: "kucuk",
        status: "planlama",
        fastPath: true,
      })
      .run();
    const out = await planTask(f.ctx, get(f, "t-plan"));
    expect(out.status).toBe("kuyruk");
    const t = get(f, "t-plan");
    expect(t.plan).toHaveLength(1);
    expect(t.plan![0]!.role).toBe("software_engineer");
    expect(t.plan![0]!.description).toContain("Request: docs/kullanim.md");
    expect(events(f, "t-plan")).toContain("Fast path: automatic single-step plan");
  });
});

describe("hızlı yol: diff denetimi (2. kapı)", () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("tek belge dosyasında birkaç satır: hızlı yolda kalır, deneme ortamı atlanabilir", async () => {
    const t = await executedFastTask(f, "t-ok", fixTypo);
    const verdict = await applyFastPathDiffGate(f.ctx, t.id, { repoPath: f.repo }, t.worktreePath!);
    expect(verdict?.ok).toBe(true);
    expect(get(f, t.id).fastPath).toBe(true);
    expect(get(f, t.id).fastPathExitReason).toBeNull();
    expect(skipStagingForFastPath(get(f, t.id), ["docs/kullanim.md"])).toBe(true);
  });

  it("satır sınırı aşılırsa normal yola düşer ve neden kaydedilir", async () => {
    const long = Array.from({ length: 45 }, (_, i) => `satır ${i}`).join("\n");
    const t = await executedFastTask(f, "t-satir", (wt) => put(wt, "docs/kullanim.md", long));
    const verdict = await applyFastPathDiffGate(f.ctx, t.id, { repoPath: f.repo }, t.worktreePath!);
    expect(verdict?.ok).toBe(false);
    const after = get(f, t.id);
    expect(after.fastPath).toBe(false);
    expect(after.fastPathExitReason).toMatch(/^satir: \d+ > 40$/);
    expect(events(f, t.id).some((m) => m.startsWith("Left the fast path: satir"))).toBe(true);
    // Normal yol: deneme ortamı atlanmaz.
    expect(skipStagingForFastPath(after, ["docs/kullanim.md"])).toBe(false);
  });

  it("ikinci dosya eklenirse normal yola düşer", async () => {
    const t = await executedFastTask(f, "t-iki", (wt) => {
      fixTypo(wt);
      put(wt, "docs/ek.md", "# Ek\n");
    });
    await applyFastPathDiffGate(f.ctx, t.id, { repoPath: f.repo }, t.worktreePath!);
    expect(get(f, t.id).fastPath).toBe(false);
    expect(get(f, t.id).fastPathExitReason).toMatch(/^dosya_sayisi:/);
  });

  it("yürütmede sınır onayı istendiyse (dış etki girişimi) normal yola düşer", async () => {
    const t = await executedFastTask(f, "t-sinir", fixTypo);
    createApproval(f.db, t.id, "sinir", "git push");
    await applyFastPathDiffGate(f.ctx, t.id, { repoPath: f.repo }, t.worktreePath!);
    expect(get(f, t.id).fastPathExitReason).toMatch(/^dis_etki:/);
  });

  it("hızlı yoldan çıkmış görev için denetim yapılmaz; hızlı yolda olmayan görev etkilenmez", async () => {
    const t = await executedFastTask(f, "t-normal", fixTypo, false);
    expect(
      await applyFastPathDiffGate(f.ctx, t.id, { repoPath: f.repo }, t.worktreePath!),
    ).toBeNull();
    expect(get(f, t.id).fastPathExitReason).toBeNull();
  });

  it("diff denetlenemezse normal yola düşer (şüphede normal yol)", async () => {
    const t = await executedFastTask(f, "t-hata", fixTypo);
    await applyFastPathDiffGate(f.ctx, t.id, { repoPath: f.repo }, join(f.dir, "yok"));
    expect(get(f, t.id).fastPath).toBe(false);
    expect(get(f, t.id).fastPathExitReason).toMatch(/^denetim:/);
  });
});

describe("hızlı yol: Workspace'in kendi deposu", () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
    f.ctx = { ...f.ctx, selfRoot: f.repo, autoDelivery: true };
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("korumalı dosyaya dokunan görev hızlı yoldan çıkar ve kritik onaya gider", async () => {
    const t = await executedFastTask(f, "t-kritik", (wt) =>
      put(wt, "apps/coordinator/src/core/limits.ts", "// değişti\n"),
    );
    await gateAndDeliver(f, t.id);
    const after = get(f, t.id);
    expect(after.fastPath).toBe(false);
    expect(after.fastPathExitReason).toMatch(/^korumali: apps\/coordinator\/src\/core\/limits\.ts/);
    const approval = f.db.select().from(approvals).where(eq(approvals.taskId, t.id)).get()!;
    expect(approval.kind).toBe("kritik");
    // Otomatik mod açıkken bile kritik teslim Direktör'ü bekler.
    expect(approval.status).toBe("bekliyor");
    expect(after.status).toBe("karar");
  });

  it("kod değişikliğinde hızlı yolda kalınsa da deneme ortamı atlanmaz", async () => {
    const t = await executedFastTask(f, "t-kod", (wt) =>
      put(wt, "apps/web/src/lib/yardimci.ts", "export const x = 1;\n"),
    );
    await applyFastPathDiffGate(f.ctx, t.id, { repoPath: f.repo }, t.worktreePath!);
    expect(get(f, t.id).fastPath).toBe(true);
    expect(skipStagingForFastPath(get(f, t.id), ["apps/web/src/lib/yardimci.ts"])).toBe(false);
  });
});

describe("hızlı yol: otomatik teslim ve Geri al aynen çalışır", () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("otomatik modda birleşir; Geri al ana daldan kaldırır; kayıtta hızlı yol işareti kalır", async () => {
    f.ctx = { ...f.ctx, autoDelivery: true };
    const t = await executedFastTask(f, "t-oto", fixTypo);
    await gateAndDeliver(f, t.id);
    const approval = f.db.select().from(approvals).where(eq(approvals.taskId, t.id)).get()!;
    expect(approval.kind).toBe("teslim");
    expect(approval.status).toBe("onaylandi");

    await applyDeliveryDecision(f.ctx, get(f, t.id));
    expect(get(f, t.id).status).toBe("kapandi");
    expect(get(f, t.id).fastPath).toBe(true);
    const merged = await git(["show", "HEAD:docs/kullanim.md"], f.repo);
    expect(merged).toContain("satır");

    f.db.insert(taskCommands).values({ taskId: t.id, kind: "geri_al" }).run();
    await processCommands(f.ctx);
    const cmd = f.db.select().from(taskCommands).orderBy(desc(taskCommands.createdAt)).get()!;
    expect(cmd.status).toBe("uygulandi");
    expect(await git(["show", "HEAD:docs/kullanim.md"], f.repo)).toContain("satr");
    expect(await git(["log", "-1", "--format=%s"], f.repo)).toMatch(/^Revert/);
  });

  it("otomatik mod kapalıyken hızlı yol görevi de Direktör onayını bekler", async () => {
    const t = await executedFastTask(f, "t-elle", fixTypo);
    await gateAndDeliver(f, t.id);
    const approval = f.db.select().from(approvals).where(eq(approvals.taskId, t.id)).get()!;
    expect(approval.status).toBe("bekliyor");
    expect(get(f, t.id).status).toBe("karar");
    expect(existsSync(join(f.repo, "docs", "kullanim.md"))).toBe(true);
  });
});
