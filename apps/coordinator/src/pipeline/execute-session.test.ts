// Tek oturumlu yürütme (model yok): tüm plan tek çağrıda, `adim_tamamla` ile canlı ilerleme,
// oturum kimliğinin saklanıp sürdürülmesi ve sürdürülemezse yeni oturuma düşülmesi.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase, projects, tasks, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Env, PlanStep, TaskProgress } from "@workspace/shared";
import { ClaudeCallError, QuotaExceededError, type StructuredCallOptions } from "../claude/client";
import type * as ClientModule from "../claude/client";
import type * as ToolsModule from "../claude/tools";
import type { StepDone, ToolContext } from "../claude/tools";
import { git } from "../git/worktree";
import type { Context } from "./context";
import { executeTask } from "./execute";

type Call = StructuredCallOptions<unknown>;
const calls: Call[] = [];
let stepDone: ((d: StepDone) => string | null) | undefined;
let behavior: (call: Call, n: number) => void = () => {};

vi.mock("../claude/tools", async (importOriginal) => {
  const actual = await importOriginal<typeof ToolsModule>();
  return {
    ...actual,
    createWorkspaceTools: (ctx: ToolContext, enabled: never[]) => {
      stepDone = ctx.onStepDone;
      return actual.createWorkspaceTools(ctx, enabled);
    },
  };
});

vi.mock("../claude/client", async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return {
    ...actual,
    runStructured: vi.fn(async (options: Call) => {
      calls.push(options);
      behavior(options, calls.length);
      return {
        output: {
          summary: "bitti",
          filesChanged: [],
          verification: "",
          openItems: [],
          decisions: [],
          blockedReason: null,
        },
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheCreationTokens: 0,
          costUsd: 0,
        },
        sessionId: "s-yeni",
        model: "test",
        durationMs: 1,
        numTurns: 1,
      };
    }),
  };
});

const plan: PlanStep[] = [1, 2, 3].map((step) => ({
  step,
  role: "software_engineer" as const,
  title: `Adım ${step}`,
  description: `İş ${step}`,
  estimatedMinutes: 5,
}));

interface Fixture {
  dir: string;
  db: Db;
  ctx: Context;
  close: () => void;
}

async function setup(): Promise<Fixture> {
  const dir = mkdtempSync(join(tmpdir(), "ws-exec-"));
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
    db: opened.db,
    ctx: { db: opened.db, env, log: pino({ level: "silent" }), selfRoot: join(dir, "baska") },
    close: () => opened.sqlite.close(),
  };
}

function addTask(f: Fixture, progress?: TaskProgress) {
  f.db
    .insert(tasks)
    .values({
      id: "t1",
      projectId: "p",
      requestText: "x",
      title: "Deneme",
      size: "orta",
      status: "yurutme",
      plan,
      ...(progress ? { progress } : {}),
    })
    .run();
  return f.db.select().from(tasks).where(eq(tasks.id, "t1")).get()!;
}

const get = (f: Fixture) => f.db.select().from(tasks).where(eq(tasks.id, "t1")).get()!;
const fresh = (): TaskProgress => ({
  completedSteps: [],
  stepResults: [],
  qaRound: 0,
  qaIssues: [],
  fixDone: false,
});

describe("tek oturumlu yürütme", () => {
  let f: Fixture;
  beforeEach(async () => {
    f = await setup();
    calls.length = 0;
    stepDone = undefined;
    behavior = () => {};
  });
  afterEach(() => {
    f.close();
    rmSync(f.dir, { recursive: true, force: true });
  });

  it("tüm plan tek çağrıda yürür; adımlar canlı işaretlenir, oturum kimliği saklanır", async () => {
    const seen: number[][] = [];
    behavior = (call) => {
      call.onSession?.("s1");
      for (const step of [1, 2, 3]) {
        expect(stepDone?.({ step, summary: `özet ${step}`, filesChanged: [] })).toBeNull();
        seen.push([...(get(f).progress?.completedSteps ?? [])]);
      }
      expect(stepDone?.({ step: 9, summary: "x", filesChanged: [] })).toContain("no step 9");
    };
    await executeTask(f.ctx, addTask(f), new AbortController());

    expect(calls).toHaveLength(1);
    expect(calls[0]!.persistSession).toBe(true);
    expect(calls[0]!.resume).toBeUndefined();
    expect(calls[0]!.maxTurns).toBe(900);
    expect(calls[0]!.prompt).toContain("to-do list");
    expect(seen).toEqual([[1], [1, 2], [1, 2, 3]]);
    const t = get(f);
    expect(t.status).toBe("kalite_kontrol");
    expect(t.progress?.sessionId).toBe("s1");
    expect(t.progress?.stepResults.at(-1)?.summary).toBe("Overall result: bitti");
  });

  it("kayıtlı oturum sürdürülür; yalnız kalan adımlar istenir", async () => {
    const progress = { ...fresh(), completedSteps: [1], sessionId: "s-eski" };
    behavior = () => {
      stepDone?.({ step: 2, summary: "iki", filesChanged: [] });
      stepDone?.({ step: 3, summary: "üç", filesChanged: [] });
    };
    await executeTask(f.ctx, addTask(f, progress), new AbortController());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.resume).toBe("s-eski");
    expect(calls[0]!.prompt).toContain("being resumed");
    expect(calls[0]!.prompt).toContain("[x] 1.");
    expect(get(f).progress?.completedSteps).toEqual([1, 2, 3]);
  });

  it("oturum sürdürülemezse bir kez yeni oturum açılır", async () => {
    behavior = (_call, n) => {
      if (n === 1) throw new ClaudeCallError("No conversation found");
    };
    await executeTask(
      f.ctx,
      addTask(f, { ...fresh(), sessionId: "s-kayip" }),
      new AbortController(),
    );
    expect(calls).toHaveLength(2);
    expect(calls[0]!.resume).toBe("s-kayip");
    expect(calls[1]!.resume).toBeUndefined();
    expect(calls[1]!.prompt).toContain("to-do list");
    // Ajan adımları işaretlemediyse başarılı oturum sonunda tamamlanmış sayılır.
    expect(get(f).progress?.completedSteps).toEqual([1, 2, 3]);
    expect(get(f).status).toBe("kalite_kontrol");
  });

  it("kota hatasında yeni oturuma düşülmez, hata yukarı iletilir", async () => {
    behavior = () => {
      throw new QuotaExceededError("limit", null);
    };
    await expect(
      executeTask(f.ctx, addTask(f, { ...fresh(), sessionId: "s1" }), new AbortController()),
    ).rejects.toBeInstanceOf(QuotaExceededError);
    expect(calls).toHaveLength(1);
    expect(get(f).progress?.sessionId).toBe("s1");
  });

  it("KG düzeltmesi yürütme oturumunun bağlamında sürer", async () => {
    const progress: TaskProgress = {
      ...fresh(),
      completedSteps: [1, 2, 3],
      qaRound: 1,
      qaIssues: [{ severity: "engel", description: "test eksik", file: null, fix: null }],
      sessionId: "s1",
    };
    await executeTask(f.ctx, addTask(f, progress), new AbortController());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.resume).toBe("s1");
    expect(calls[0]!.prompt).toContain("test eksik");
    expect(get(f).progress?.fixDone).toBe(true);
  });
});
