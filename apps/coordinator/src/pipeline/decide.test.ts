// Teslim kararı uçtan uca (M4 kabul): onay → merge + push + hafıza; revize → yürütmeye dönüş;
// red → dal/worktree silinir, ana koda dokunulmaz. Geçici git deposu + yerel "uzak depo"; model yok.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desc, eq } from "drizzle-orm";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  approvals,
  memoryProposals,
  openDatabase,
  settings,
  projects,
  taskCommands,
  tasks,
  type Db,
  type Task,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Env, TaskProgress } from "@workspace/shared";
import { commitAll, createWorktree, git } from "../git/worktree";
import type { Context } from "./context";
import { processCommands } from "./commands";
import { applyDeliveryDecision } from "./decide";
import { deliverTask } from "./deliver";

/** Dosyayı okur; Windows'ta git'in CRLF çıkışını LF'ye çevirir. */
const rd = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

interface Fixture {
  dir: string;
  repo: string;
  remote: string;
  db: Db;
  ctx: Context;
  close: () => void;
  projectId: string;
}

async function setup(): Promise<Fixture> {
  const dir = mkdtempSync(join(tmpdir(), "ws-decide-"));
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
  writeFileSync(join(repo, "README.md"), "# Test\n");
  writeFileSync(
    join(repo, ".memory", "status.md"),
    "# Durum\n\n## Aşamalar\n- x\n\n## Açık görevler\n- (henüz Workspace üzerinden görev verilmedi)\n\n## Engeller\n- yok\n",
  );
  writeFileSync(join(repo, ".memory", "decisions.md"), "# Kararlar\n");
  writeFileSync(join(repo, ".memory", "notes.md"), "# Notlar\n");
  writeFileSync(join(repo, ".memory", "assets.md"), "# Varlıklar\n");
  await git(["add", "-A"], repo);
  await git(["commit", "-q", "-m", "init"], repo);
  await git(["remote", "add", "origin", remote], repo);
  await git(["push", "-q", "-u", "origin", "main"], repo);

  const opened = openDatabase({
    path: join(dir, "t.db"),
    migrationsFolder: defaultMigrationsFolder(),
  });
  const db = opened.db;
  const projectId = "p1";
  db.insert(projects)
    .values({
      id: projectId,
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
    remote,
    db,
    // Elle karar akışı sınanır; otomatik teslim ayrıca aşağıda.
    ctx: {
      db,
      env,
      log: pino({ level: "silent" }),
      autoDelivery: false,
      directorSummary: false,
    },
    close: () => opened.sqlite.close(),
    projectId,
  };
}

/** Yürütmesi bitmiş, teslim durumunda bir görev: dalda yeni bir dosya ve bir hafıza önerisi. */
async function taskInDelivery(f: Fixture, id: string, title: string): Promise<Task> {
  const progress: TaskProgress = {
    completedSteps: [1],
    stepResults: [
      {
        step: 1,
        summary: "Belge yazıldı",
        filesChanged: ["docs/belge.md"],
        decisions: [{ decision: "Belge docs/ altına kondu", reason: "Depo düzeni" }],
      },
    ],
    qaRound: 1,
    qaIssues: [],
    fixDone: false,
  };
  f.db
    .insert(tasks)
    .values({
      id,
      projectId: f.projectId,
      requestText: "belge yaz",
      title,
      size: "kucuk",
      status: "teslim",
      plan: [{ step: 1, role: "software_engineer", description: "yaz", estimatedMinutes: 5 }],
      progress,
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
  mkdirSync(join(wt.path, "docs"), { recursive: true });
  writeFileSync(join(wt.path, "docs", "belge.md"), "# Belge\n");
  await commitAll(wt.path, "Add belge");
  f.db
    .insert(memoryProposals)
    .values({
      taskId: id,
      file: "notlar",
      op: "ekle",
      text: "- Yeni ders: testler önce.",
      role: "software_engineer",
    })
    .run();
  return f.db.select().from(tasks).where(eq(tasks.id, id)).get()!;
}

function decide(
  f: Fixture,
  taskId: string,
  status: "onaylandi" | "revize" | "reddedildi",
  note?: string,
) {
  const a = f.db
    .select()
    .from(approvals)
    .where(eq(approvals.taskId, taskId))
    .all()
    .find((x) => x.status === "bekliyor");
  f.db
    .update(approvals)
    .set({ status, decisionNote: note ?? null, decidedAt: new Date().toISOString() })
    .where(eq(approvals.id, a!.id))
    .run();
}

const get = (f: Fixture, id: string) => f.db.select().from(tasks).where(eq(tasks.id, id)).get()!;

// Gerçek git işlemleri tam paket yükünde 15 sn'yi aşabiliyor.
const GIT_TIMEOUT = 120_000; // tek başına ~40 sn (2026-12-11 ölçümü)

describe("otomatik teslim ve geri alma", { timeout: GIT_TIMEOUT }, () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
    f.ctx = { ...f.ctx, autoDelivery: true };
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  const command = async (taskId: string) => {
    f.db.insert(taskCommands).values({ taskId, kind: "geri_al" }).run();
    await processCommands(f.ctx);
    return f.db.select().from(taskCommands).orderBy(desc(taskCommands.createdAt)).get()!;
  };

  it("KG'den geçen teslim onay beklemeden birleşir; Geri al ana daldan kaldırır", async () => {
    const task = await taskInDelivery(f, "t-oto", "Belge yaz");
    await deliverTask(f.ctx, task);
    const approval = f.db.select().from(approvals).where(eq(approvals.taskId, "t-oto")).get()!;
    expect(approval.status).toBe("onaylandi");
    expect(approval.decisionNote).toContain("Auto-delivery");

    await applyDeliveryDecision(f.ctx, get(f, "t-oto"));
    expect(get(f, "t-oto").status).toBe("kapandi");
    expect(existsSync(join(f.repo, "docs", "belge.md"))).toBe(true);

    const cmd = await command("t-oto");
    expect(cmd.status).toBe("uygulandi");
    expect(existsSync(join(f.repo, "docs", "belge.md"))).toBe(false);
    expect(await git(["log", "-1", "--format=%s"], f.repo)).toMatch(/^Revert/);
    expect(await git(["rev-parse", "main"], f.remote)).toBe(
      await git(["rev-parse", "main"], f.repo),
    );

    expect((await command("t-oto")).status).toBe("reddedildi"); // ikinci kez geri alınmaz
  });

  it("birleştirilmemiş görev geri alınamaz", async () => {
    const task = await taskInDelivery(f, "t-yok", "Belge yaz");
    expect((await command(task.id)).status).toBe("reddedildi");
  });
});

describe("teslim kararı uçtan uca", { timeout: GIT_TIMEOUT }, () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("teslim paketi hafıza diff'ini içerir ve ana dala dokunmaz", async () => {
    const task = await taskInDelivery(f, "t-teslim", "Belge yaz");
    await deliverTask(f.ctx, task);
    const approval = f.db.select().from(approvals).where(eq(approvals.taskId, "t-teslim")).get()!;
    expect(approval.kind).toBe("teslim");
    expect(approval.memoryDiff).toContain("+- Yeni ders: testler önce.");
    expect(approval.memoryDiff).toContain("Koordinatör");
    expect(approval.memoryDiff).toContain("teslim onayı bekliyor");
    expect(approval.summary).toContain("Changed files: 1");
    expect(get(f, "t-teslim").status).toBe("karar");
    // hafıza yalnızca onayla değişir: ana dal aynı
    expect(rd(join(f.repo, ".memory", "notes.md"))).toBe("# Notlar\n");
    expect(existsSync(join(f.repo, "docs", "belge.md"))).toBe(false);
  });

  it("onay: birleştirir, hafızayı günceller, push eder ve temizler", async () => {
    const task = await taskInDelivery(f, "t-onay", "Belge yaz");
    await deliverTask(f.ctx, task);
    decide(f, "t-onay", "onaylandi");
    await applyDeliveryDecision(f.ctx, get(f, "t-onay"));

    const done = get(f, "t-onay");
    expect(done.status).toBe("kapandi");
    expect(done.worktreePath).toBeNull();
    expect(existsSync(join(f.repo, "docs", "belge.md"))).toBe(true);
    expect(rd(join(f.repo, ".memory", "notes.md"))).toContain("Yeni ders");
    const decisions = rd(join(f.repo, ".memory", "decisions.md"));
    expect(decisions).toContain("Belge docs/ altına kondu · Depo düzeni · — · Koordinatör");
    const status = rd(join(f.repo, ".memory", "status.md"));
    expect(status).toContain("<!-- workspace:gorevler -->");
    expect(status).toMatch(/Son tamamlananlar\n- \d{4}-\d{2}-\d{2} · Belge yaz — onaylandı/);
    expect(status).not.toContain("henüz Workspace üzerinden");
    expect(status).toContain("## Engeller");
    const assets = rd(join(f.repo, ".memory", "assets.md"));
    expect(assets).toContain("`docs/belge.md` — Belge yaz");

    const local = await git(["rev-parse", "main"], f.repo);
    const remote = await git(["rev-parse", "main"], f.remote);
    expect(remote).toBe(local);
    expect(await git(["branch", "--list", "ws/*"], f.repo)).toBe("");
    expect(existsSync(join(f.ctx.env.WORKTREE_DIR, "t-onay"))).toBe(false);
  });

  it("revize: not düzeltme turuna verilir, görev yürütmeye döner", async () => {
    const task = await taskInDelivery(f, "t-revize", "Belge yaz");
    await deliverTask(f.ctx, task);
    decide(f, "t-revize", "revize", "Başlığı İngilizce yap");
    await applyDeliveryDecision(f.ctx, get(f, "t-revize"));

    const t = get(f, "t-revize");
    expect(t.status).toBe("yurutme");
    expect(t.progress?.qaIssues[0]?.description).toContain("Başlığı İngilizce yap");
    expect(t.progress?.qaRound).toBe(0);
    expect(t.progress?.fixDone).toBe(false);
    expect(existsSync(t.worktreePath!)).toBe(true);
    expect(existsSync(join(f.repo, "docs", "belge.md"))).toBe(false);
  });

  it("red: dal ve worktree silinir, ana koda dokunulmaz; gerekçe kararlar.md'ye yazılır", async () => {
    const task = await taskInDelivery(f, "t-red", "Belge yaz");
    await deliverTask(f.ctx, task);
    const before = await git(["rev-parse", "main"], f.repo);
    decide(f, "t-red", "reddedildi", "Gerek kalmadı");
    await applyDeliveryDecision(f.ctx, get(f, "t-red"));

    const t = get(f, "t-red");
    expect(t.status).toBe("kapandi");
    expect(existsSync(join(f.repo, "docs", "belge.md"))).toBe(false);
    expect(rd(join(f.repo, ".memory", "notes.md"))).toBe("# Notlar\n");
    expect(await git(["branch", "--list", "ws/*"], f.repo)).toBe("");
    const decisions = rd(join(f.repo, ".memory", "decisions.md"));
    expect(decisions).toContain('"Belge yaz" teslimi reddedildi · Gerek kalmadı · — · Direktör');
    // tek değişiklik kararlar.md commit'i
    const changed = await git(["diff", "--name-only", before, "main"], f.repo);
    expect(changed).toBe(".memory/decisions.md");
  });

  it("red (gerekçesiz): ana depo hiç değişmez", async () => {
    const task = await taskInDelivery(f, "t-red2", "Belge yaz");
    await deliverTask(f.ctx, task);
    const before = await git(["rev-parse", "main"], f.repo);
    decide(f, "t-red2", "reddedildi");
    await applyDeliveryDecision(f.ctx, get(f, "t-red2"));
    expect(get(f, "t-red2").status).toBe("kapandi");
    expect(await git(["rev-parse", "main"], f.repo)).toBe(before);
  });

  it("ana depoda commit'lenmemiş değişiklik varsa onay birleştirmez", async () => {
    const task = await taskInDelivery(f, "t-kirli", "Belge yaz");
    await deliverTask(f.ctx, task);
    writeFileSync(join(f.repo, "README.md"), "# Değişti\n");
    decide(f, "t-kirli", "onaylandi");
    await expect(applyDeliveryDecision(f.ctx, get(f, "t-kirli"))).rejects.toThrow(/uncommitted/);
    expect(existsSync(join(f.repo, "docs", "belge.md"))).toBe(false);
  });
});

describe("Workspace'in kendi deposu (PLAN bölüm 10)", { timeout: GIT_TIMEOUT }, () => {
  let f: Fixture;
  let updates: string[];
  beforeEach(async () => {
    f = await setup();
    updates = [];
    f.ctx = { ...f.ctx, selfRoot: f.repo, selfUpdate: (prev) => updates.push(prev) };
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("korumalı çekirdeğe dokunan teslim kritik onaya düşer", async () => {
    const task = await taskInDelivery(f, "t-kritik", "Sınırı değiştir");
    mkdirSync(join(task.worktreePath!, "apps/coordinator/src/core"), { recursive: true });
    writeFileSync(join(task.worktreePath!, "apps/coordinator/src/core/limits.ts"), "// değişti\n");
    await commitAll(task.worktreePath!, "Change limits");
    await deliverTask(f.ctx, get(f, "t-kritik"));

    const approval = f.db.select().from(approvals).where(eq(approvals.taskId, "t-kritik")).get()!;
    expect(approval.kind).toBe("kritik");
    expect(approval.summary).toContain("Protected core is changing");
    expect(JSON.stringify(approval.previews)).toContain("apps/coordinator/src/core/limits.ts");
  });

  it("korumalı olmayan değişiklik olağan teslimdir; onayda güncelleme başlatılır", async () => {
    const task = await taskInDelivery(f, "t-self", "Belge ekle");
    const before = await git(["rev-parse", "HEAD"], f.repo);
    await deliverTask(f.ctx, task);
    expect(f.db.select().from(approvals).get()!.kind).toBe("teslim");
    decide(f, "t-self", "onaylandi");
    await applyDeliveryDecision(f.ctx, get(f, "t-self"));
    expect(get(f, "t-self").status).toBe("kapandi");
    expect(updates).toEqual([before]);
  });

  it("kritik onay da aynı birleştirme yolundan geçer", async () => {
    const task = await taskInDelivery(f, "t-k2", "Betik değiştir");
    mkdirSync(join(task.worktreePath!, "scripts"), { recursive: true });
    writeFileSync(join(task.worktreePath!, "scripts", "x.ps1"), "# x\n");
    await commitAll(task.worktreePath!, "Add script");
    await deliverTask(f.ctx, get(f, "t-k2"));
    decide(f, "t-k2", "onaylandi");
    await applyDeliveryDecision(f.ctx, get(f, "t-k2"));
    expect(get(f, "t-k2").status).toBe("kapandi");
    expect(existsSync(join(f.repo, "scripts", "x.ps1"))).toBe(true);
    expect(updates).toHaveLength(1);
  });

  it("başka projelerde güncelleme başlatılmaz", async () => {
    f.ctx = { ...f.ctx, selfRoot: join(f.dir, "baska") };
    const task = await taskInDelivery(f, "t-other", "Belge");
    await deliverTask(f.ctx, task);
    decide(f, "t-other", "onaylandi");
    await applyDeliveryDecision(f.ctx, get(f, "t-other"));
    expect(updates).toHaveLength(0);
  });
});

describe("ana dalla birleştirme çakışması (paralel görevler)", { timeout: GIT_TIMEOUT }, () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  async function conflictOnMain(f: Fixture) {
    mkdirSync(join(f.repo, "docs"), { recursive: true });
    writeFileSync(join(f.repo, "docs", "belge.md"), "# Başka görevin belgesi\n");
    await commitAll(f.repo, "Parallel change");
  }

  it("otomatik birleştirilmez; görev dalı yeniden temellendirilip düzeltme turuna döner", async () => {
    const task = await taskInDelivery(f, "t-cakisma", "Belge yaz");
    await deliverTask(f.ctx, task);
    await conflictOnMain(f);
    const mainBefore = await git(["rev-parse", "main"], f.repo);
    decide(f, "t-cakisma", "onaylandi");
    await applyDeliveryDecision(f.ctx, get(f, "t-cakisma"));

    const t = get(f, "t-cakisma");
    expect(t.status).toBe("yurutme");
    expect(t.progress?.mergeConflicts).toBe(1);
    expect(t.progress?.fixDone).toBe(false);
    expect(t.progress?.qaIssues[0]?.description).toContain("docs/belge.md");
    expect(await git(["rev-parse", "main"], f.repo)).toBe(mainBefore);
    expect(await git(["diff", "--name-only", "--diff-filter=U"], t.worktreePath!)).toContain(
      "docs/belge.md",
    );
  });

  it("çakışma sınırı aşılınca Direktör'e engel olarak düşer", async () => {
    const task = await taskInDelivery(f, "t-sinir", "Belge yaz");
    await deliverTask(f.ctx, task);
    await conflictOnMain(f);
    f.db
      .update(tasks)
      .set({ progress: { ...get(f, "t-sinir").progress!, mergeConflicts: 2 } })
      .where(eq(tasks.id, "t-sinir"))
      .run();
    decide(f, "t-sinir", "onaylandi");
    await expect(applyDeliveryDecision(f.ctx, get(f, "t-sinir"))).rejects.toThrow("conflicted");
  });

  it("Direktör güveni düşük ayarladıysa teslim otomatik birleşmez", async () => {
    const task = await taskInDelivery(f, "t-guven", "Belge yaz");
    f.db
      .insert(settings)
      .values({ key: "direktor_tercihleri", value: JSON.stringify({ guven: 20 }) })
      .run();
    await deliverTask({ ...f.ctx, autoDelivery: true }, task);
    expect(get(f, "t-guven").status).toBe("karar");
    const a = f.db.select().from(approvals).where(eq(approvals.taskId, "t-guven")).get()!;
    expect(a.status).toBe("bekliyor");
  });

  it("çakışması çözülmüş iş otomatik teslim edilmez", async () => {
    const task = await taskInDelivery(f, "t-oto", "Belge yaz");
    f.db
      .update(tasks)
      .set({ progress: { ...task.progress!, mergeConflicts: 1 } })
      .where(eq(tasks.id, "t-oto"))
      .run();
    await deliverTask({ ...f.ctx, autoDelivery: true }, get(f, "t-oto"));
    expect(get(f, "t-oto").status).toBe("karar");
    const a = f.db.select().from(approvals).where(eq(approvals.taskId, "t-oto")).get()!;
    expect(a.status).toBe("bekliyor");
  });
});
