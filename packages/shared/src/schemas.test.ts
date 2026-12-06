import { describe, expect, it } from "vitest";
import { createTaskRequestSchema, envSchema, planSchema } from "./schemas";
import { ROLES, TASK_STATUSES } from "./constants";

describe("envSchema", () => {
  it("varsayılanları doldurur", () => {
    const env = envSchema.parse({
      WORKSPACE_ROOT: "C:\\Workspace",
      DB_PATH: "C:\\Workspace\\veri\\workspace.db",
      WORKTREE_DIR: "C:\\Workspace\\veri\\worktrees",
      LOG_DIR: "C:\\Workspace\\veri\\logs",
    });
    expect(env.WEB_PORT).toBe(4100);
    expect(env.CLAUDE_AUTH).toBe("subscription");
    expect(env.MAX_PARALLEL_TASKS).toBe(2);
  });

  it("bozuk sessiz saat biçimini reddeder", () => {
    const result = envSchema.safeParse({
      WORKSPACE_ROOT: "x",
      DB_PATH: "x",
      WORKTREE_DIR: "x",
      LOG_DIR: "x",
      QUIET_HOURS: "gece",
    });
    expect(result.success).toBe(false);
  });
});

describe("planSchema", () => {
  it("geçerli planı kabul eder", () => {
    const plan = planSchema.parse({
      steps: [
        { step: 1, role: "software_engineer", description: "README düzelt", estimatedMinutes: 10 },
      ],
    });
    expect(plan.steps).toHaveLength(1);
  });

  it("bilinmeyen rolü reddeder", () => {
    const result = planSchema.safeParse({
      steps: [{ step: 1, role: "pilot", description: "x", estimatedMinutes: 1 }],
    });
    expect(result.success).toBe(false);
  });
});

describe("createTaskRequestSchema", () => {
  it("boş talebi reddeder", () => {
    expect(createTaskRequestSchema.safeParse({ text: "  " }).success).toBe(false);
  });
});

describe("sabitler", () => {
  it("aktif ajan rolleri: Aşama 1 dörtlüsü + Aşama 2'nin Elektronik ve Mekanik Tasarım rolleri", () => {
    expect(ROLES.filter((r) => r.activeInPhase1).map((r) => r.code)).toEqual([
      "coordinator",
      "software_engineer",
      "research_analyst",
      "qa_engineer",
      "electronics_engineer",
      "mechanical_engineer",
    ]);
  });

  it("görev durumları PLAN bölüm 5 ile aynı sayıdadır", () => {
    expect(TASK_STATUSES).toHaveLength(14);
  });
});
