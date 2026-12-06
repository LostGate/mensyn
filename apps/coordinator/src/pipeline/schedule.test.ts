import { describe, expect, it } from "vitest";
import { canRunAlongside, filesOverlap, parallelLimit, type ScheduleTask } from "./schedule";

const task = (id: string, extra: Partial<ScheduleTask> = {}): ScheduleTask => ({
  id,
  projectId: "p",
  parentId: null,
  size: "orta",
  estimatedFiles: [`src/${id}.ts`],
  ...extra,
});
const opts = { selfProjectId: "ws", openIds: new Set<string>() };

describe("paralel yürütme kuralları", () => {
  it("kota arttıkça sınır kısılır; veri yoksa yapılandırılan sınır", () => {
    expect(parallelLimit(4, null)).toBe(4);
    expect(parallelLimit(4, 79)).toBe(4);
    expect(parallelLimit(4, 80)).toBe(2);
    expect(parallelLimit(2, 85)).toBe(1);
    expect(parallelLimit(4, 90)).toBe(1);
  });

  it("dosya çakışması: aynı yol, klasör, paket manifesti, migrasyon klasörü", () => {
    expect(filesOverlap("src/a.ts", "./src/a.ts")).toBe(true);
    expect(filesOverlap("src", "src/a.ts")).toBe(true);
    expect(filesOverlap("package.json", "apps/web/package-lock.json")).toBe(true);
    expect(
      filesOverlap("packages/db/drizzle/0009.sql", "packages/db/drizzle/meta/_journal.json"),
    ).toBe(true);
    expect(filesOverlap("src/a.ts", "src/b.ts")).toBe(false);
    expect(filesOverlap(String.raw`src\A.ts`, "src/a.ts")).toBe(true);
  });

  it("farklı projeler serbest; aynı projede bağımsız ve küçük/orta işler yan yana", () => {
    expect(canRunAlongside(task("a"), [task("b", { projectId: "q" })], opts).ok).toBe(true);
    expect(canRunAlongside(task("a"), [task("b")], opts).ok).toBe(true);
  });

  it("şüphede seri: dosyalar belirsiz, büyük iş, çakışan dosya, Workspace deposu", () => {
    expect(canRunAlongside(task("a", { estimatedFiles: null }), [task("b")], opts).ok).toBe(false);
    expect(canRunAlongside(task("a"), [task("b", { estimatedFiles: [] })], opts).ok).toBe(false);
    expect(canRunAlongside(task("a", { size: "buyuk" }), [task("b")], opts).ok).toBe(false);
    expect(canRunAlongside(task("a", { estimatedFiles: ["src/b.ts"] }), [task("b")], opts)).toEqual(
      { ok: false, reason: "same files (src/b.ts)" },
    );
    expect(
      canRunAlongside(task("a", { projectId: "ws" }), [task("b", { projectId: "ws" })], opts).ok,
    ).toBe(false);
  });

  it("bağımlı görev, bağlı olduğu iş bitmeden başlamaz", () => {
    const open = { ...opts, openIds: new Set(["kok"]) };
    expect(canRunAlongside(task("a", { parentId: "kok" }), [], open).ok).toBe(false);
    expect(canRunAlongside(task("a", { parentId: "kok" }), [], opts).ok).toBe(true);
    expect(canRunAlongside(task("a", { parentId: "b" }), [task("b")], opts).ok).toBe(false);
  });
});
