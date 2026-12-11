import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contextFigures, growVars, lastActivity } from "./worker-window";
import { parseCommit, parseShortstat, pickWorktree } from "@/lib/worker-branch";

describe("çalışan penceresi: karttan büyüme", () => {
  it("pencere merkezinden kartın merkezine kayar ve kartın boyuna küçülür", () => {
    const v = growVars(
      { left: 900, top: 100, width: 400, height: 200 },
      { left: 100, top: 50, width: 1200, height: 800 },
    );
    expect(v["--hap-x"]).toBe("400px"); // 1100 - 700
    expect(v["--hap-y"]).toBe("-250px"); // 200 - 450
    expect(v["--hap-sx"]).toBe("0.333");
    expect(v["--hap-sy"]).toBe("0.25");
  });
  it("kart bilinmiyorsa değişken yok (CSS varsayılanı: hafif büyüme)", () => {
    expect(growVars(null, { left: 0, top: 0, width: 100, height: 100 })).toEqual({});
  });
});

describe("çalışan penceresi: bilinmeyen değer uydurulmaz", () => {
  it("bağlam: canlı toplam ve pencere, yoksa son ölçüm; hiçbiri yoksa null", () => {
    expect(contextFigures(null, undefined)).toBeNull();
    expect(contextFigures(84_000, undefined)).toEqual({ total: 84_000, window: null });
    expect(contextFigures(84_000, { live: { total: 90_000, window: 200_000, time: "x" } })).toEqual(
      { total: 90_000, window: 200_000 },
    );
  });
  it("son etkinlik en yeni an; veri yoksa null", () => {
    expect(lastActivity(undefined)).toBeNull();
    const m = {
      open: true,
      running: false,
      lastOutput: null,
      lastDelivery: "2026-12-07T10:00:00Z",
      turnStartedAt: "2026-12-07T11:00:00Z",
    };
    expect(lastActivity(m)).toBe(Date.parse("2026-12-07T11:00:00Z"));
  });
});

describe("çalışan penceresi: dal", () => {
  it("commit satırını ayrıştırır, bozuksa null", () => {
    expect(parseCommit("a1b2c3d\x1fAdd window\x1f1765000000\n")).toEqual({
      hash: "a1b2c3d",
      subject: "Add window",
      time: 1765000000_000,
    });
    expect(parseCommit("")).toBeNull();
  });
  it("main'e göre eklenen/silinen satırı ayrıştırır", () => {
    expect(parseShortstat(" 3 files changed, 152 insertions(+), 12 deletions(-)\n")).toEqual({
      added: 152,
      removed: 12,
    });
    expect(parseShortstat(" 1 file changed, 1 insertion(+)\n")).toEqual({ added: 1, removed: 0 });
    expect(parseShortstat("")).toEqual({ added: 0, removed: 0 });
  });
  it("işin projesindeki worktree; yoksa en son kullanılan", () => {
    const list = [
      { repo: "system", used: 10 },
      { repo: "knowledge", used: 30 },
    ];
    expect(pickWorktree(list, "system")).toBe("system");
    expect(pickWorktree(list, "sistem")).toBe("system");
    expect(pickWorktree(list, "baska")).toBe("knowledge");
    expect(pickWorktree([], null)).toBeNull();
  });
});

describe("çalışan penceresi: kart pencereye dönüşür, terminal yeniden bağlanmaz", () => {
  const view = readFileSync(resolve(__dirname, "team-view.tsx"), "utf8");
  it("aynı TerminalPane pencerenin sağında; sol panel yalnız pencerede", () => {
    expect(view.match(/<TerminalPane/g)).toHaveLength(1);
    expect(view).toMatch(/\{big && \(\s*<WorkerPanel/);
    expect(view).toMatch(/hap-buyu calisan-penceresi fixed/);
    expect(view).toMatch(/useGrowFrom\(cardRef, cardBox, big\)/);
  });
  it("Esc ve dışarı tıklama canlandırmayla kapatır; kapat düğmesi var", () => {
    expect(view).toMatch(/if \(e\.key !== "Escape"\) return;[\s\S]{0,80}softClose\(expanded\)/);
    expect(view).toMatch(/onPointerDown=\{\(\) => softClose\(expanded\)\}/);
    expect(view).toMatch(/data-pencere-kapat/);
  });
  it("ızgarada kartın yeri tutulur (öteki kartlar kaymaz)", () => {
    expect(view).toMatch(/data-kart-yeri/);
  });
});
