import { describe, expect, it } from "vitest";
import {
  SUGGESTION_BUDGET_PERCENT,
  startStatus,
  budgetAdvance,
  budgetUsed,
  budgetResolve,
  budgetSummary,
  type BudgetStatus,
  type LogSummary,
} from "./gunluk-ozet";

const task = (queueId: string) => ({ queueId: queueId, start: null, end: null, closed: false });
const status = (o: Record<string, string>) => new Map(Object.entries(o)) as never;

describe("öneri bütçesi (eski kayıt)", () => {
  it("eski alan adlı bütçe kaydı yeni adlarla okunur", () => {
    const d = budgetResolve(
      JSON.stringify({ hafta: "H1", isler: [{ kuyrukId: "a", basla: 3, son: 9, kapandi: true }] }),
    );
    expect(d).toEqual({ week: "H1", jobs: [{ queueId: "a", start: 3, end: 9, closed: true }] });
  });
});

describe("öneri bütçesi", () => {
  it("işin sürdüğü sürede haftalık yüzdedeki artışı sayar", () => {
    let d: BudgetStatus = { week: "H1", jobs: [task("a")] };
    d = budgetAdvance(d, "H1", 30, status({ a: "bekliyor" }));
    expect(budgetUsed(d)).toBe(0);
    d = budgetAdvance(d, "H1", 31, status({ a: "suruyor" }));
    d = budgetAdvance(d, "H1", 36, status({ a: "suruyor" }));
    expect(budgetUsed(d)).toBe(5);
    d = budgetAdvance(d, "H1", 38, status({ a: "bitti" }));
    expect(d.jobs[0]!.closed).toBe(true);
    // bittikten sonraki artış sayılmaz
    d = budgetAdvance(d, "H1", 60, status({ a: "bitti" }));
    expect(budgetUsed(d)).toBe(7);
  });

  it("yüzde ölçülemeyince son bilinen değer kalır", () => {
    let d: BudgetStatus = { week: "H1", jobs: [task("a")] };
    d = budgetAdvance(d, "H1", 10, status({ a: "suruyor" }));
    d = budgetAdvance(d, "H1", 14, status({ a: "suruyor" }));
    d = budgetAdvance(d, "H1", null, status({ a: "suruyor" }));
    expect(budgetUsed(d)).toBe(4);
  });

  it("hiç başlamadan iptal edilen iş bütçe harcamaz", () => {
    let d: BudgetStatus = { week: "H1", jobs: [task("a")] };
    d = budgetAdvance(d, "H1", 50, status({ a: "iptal" }));
    expect(d.jobs[0]).toMatchObject({ start: null, closed: true });
    expect(budgetUsed(d)).toBe(0);
  });

  it("yeni haftada biten işler düşer, süren iş yeniden ölçülür", () => {
    let d: BudgetStatus = { week: "H1", jobs: [task("a"), task("b")] };
    d = budgetAdvance(d, "H1", 70, status({ a: "suruyor", b: "suruyor" }));
    d = budgetAdvance(d, "H1", 90, status({ a: "bitti", b: "suruyor" }));
    expect(budgetUsed(d)).toBe(40);
    d = budgetAdvance(d, "H2", 2, status({ a: "bitti", b: "suruyor" }));
    expect(d.jobs.map((i) => i.queueId)).toEqual(["b"]);
    d = budgetAdvance(d, "H2", 5, status({ b: "suruyor" }));
    expect(budgetUsed(d)).toBe(3);
  });

  it("sınıra ulaşınca dolu sayılır", () => {
    const d: BudgetStatus = {
      week: "H1",
      jobs: [{ queueId: "a", start: 10, end: 10 + SUGGESTION_BUDGET_PERCENT, closed: true }],
    };
    expect(budgetSummary(d, true)).toEqual({
      used: SUGGESTION_BUDGET_PERCENT,
      limit: SUGGESTION_BUDGET_PERCENT,
      full: true,
    });
    expect(budgetSummary({ week: null, jobs: [] }, false).used).toBeNull();
  });
});

describe("Başlat durumu", () => {
  const summary = (o: Partial<LogSummary> = {}): LogSummary => ({
    date: "2026-11-16",
    finished: [],
    pending: [],
    suggestions: [],
    budget: { used: 0, limit: 20, full: false },
    ...o,
  });
  const suggestion = {
    id: "o1",
    project: "robot-projesi",
    projectName: "Sample Robotics",
    title: "x",
    benefit: "y",
    magnitude: "kucuk" as const,
    task: "z",
    status: "bekliyor" as const,
  };

  it("bütçe doluyken pasif ve nedeni yazılı", () => {
    const d = startStatus(summary({ budget: { used: 21, limit: 20, full: true } }), suggestion);
    expect(d.aktif).toBe(false);
    expect(d.neden).toMatch(/payı doldu/);
  });

  it("eski kartta ve başlamış öneride pasif", () => {
    expect(startStatus(summary({ stale: true }), suggestion).aktif).toBe(false);
    expect(startStatus(summary(), { ...suggestion, status: "baslatildi", queueNo: 4 }).neden).toBe(
      "Kuyrukta (#4)",
    );
    expect(startStatus(summary(), suggestion).aktif).toBe(true);
  });
});
