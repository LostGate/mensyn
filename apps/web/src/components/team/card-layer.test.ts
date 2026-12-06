import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// #147 (2026-11-25): kartın yüz katmanı (soru + cevap düğmeleri) gizli terminalin kapsayıcısından
// önce çiziliyordu; ikisi de konumlu ve z-index'siz olduğundan sonraki (terminal) üstte kalıyor,
// gerçek tıklama düğme yerine karta gidip terminali açıyordu. element.click() bunu göstermez.
describe("ekip kartı: cevap düğmeleri gizli terminalin üstünde", () => {
  const source = readFileSync(resolve(__dirname, "team-view.tsx"), "utf8");

  it("yüz katmanı z-index taşır ve terminalden önce çizilir", () => {
    const face = source.match(/className="kart-orta [^"]*"/)?.[0] ?? "";
    expect(face).toMatch(/\babsolute\b/);
    expect(face).toMatch(/\bpointer-events-none\b/);
    expect(face).toMatch(/\bz-(10|20|30|40|50)\b/);
    // Terminal kapsayıcısı (relative h-full w-full) z-index'siz: yüz katmanı onun üstünde kalmalı.
    const pane = readFileSync(resolve(__dirname, "terminal-pane.tsx"), "utf8");
    expect(pane).toMatch(/className="relative h-full w-full"/);
    const panePlace = source.indexOf("<TerminalPane");
    for (const body of ["<CardPending", "<WorkerBody", "<IdleBody"]) {
      expect(source.indexOf(body)).toBeGreaterThan(-1);
      expect(source.indexOf(body)).toBeLessThan(panePlace);
    }
    // Çalışan ve boştaki gövdenin kendi katmanı da konumlu, z-index'li ve tıklamayı geçirir.
    for (const file of ["worker-body.tsx", "idle-body.tsx"]) {
      const g =
        readFileSync(resolve(__dirname, file), "utf8").match(/className="kart-orta [^"]*"/)?.[0] ??
        "";
      expect(g).toMatch(/\babsolute\b/);
      expect(g).toMatch(/\bpointer-events-none\b/);
      expect(g).toMatch(/\bz-(10|20|30|40|50)\b/);
    }
  });
});

describe("ekip kartı: düğme ızgarası", () => {
  it("yetim düğme bırakmaz (tek sayıda sonuncu tam genişlik)", async () => {
    const { grid } = await import("./card-pending");
    expect(grid(1)).toBe("grid-cols-1");
    expect(grid(2)).toBe("grid-cols-2");
    expect(grid(3)).toContain("[&>:last-child]:col-span-2");
    expect(grid(4)).toBe("grid-cols-2");
    expect(grid(5)).toContain("[&>:last-child]:col-span-2");
  });
});
