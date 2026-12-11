import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TaskCourse } from "@workspace/shared";
import type { MemberActivity } from "@/lib/workshop/status";
import { idleInfo, idleDuration, progress, cardState, roleTasks } from "./team-card";

const SRC = resolve(__dirname, "..");

const is = (p: Partial<TaskCourse>): TaskCourse => ({
  no: 1,
  role: "calisan1",
  project: "workspace",
  topic: "Kartlar",
  status: "calisiyor",
  done: false,
  basladi: 0,
  sureMs: 0,
  asama: null,
  steps: null,
  simdi: null,
  tahmin: null,
  kapat: { status: "guvenli", items: [], surer: false },
  ...p,
});

describe("kart hâli", () => {
  it("yüz hâlinden çalışan / bekleyen / boşta / kapalı", () => {
    expect(cardState("komut", false)).toBe("calisiyor");
    expect(cardState("bitti", false)).toBe("calisiyor");
    expect(cardState("bosta", false)).toBe("bosta");
    expect(cardState("uyku", false)).toBe("kapali");
    expect(cardState("hata", false)).toBe("kapali");
    expect(cardState("yenileniyor", false)).toBe("kapali");
    expect(cardState("bosta", true)).toBe("bekliyor");
  });
});

describe("çalışan kartın ilerlemesi", () => {
  it("defter adımlarından oran ve süren adım", () => {
    const g = progress(
      is({
        steps: [
          { text: "Bir", status: "bitti" },
          { text: "İki", status: "suruyor" },
          { text: "Üç", status: "bekliyor" },
        ],
      }),
      {
        open: true,
        running: true,
        lastOutput: null,
        task: { title: "Kart", project: "Workspace", time: "" },
      },
    );
    expect([g.tamam, g.toplam, g.simdi, g.baslik, g.proje]).toEqual([
      1,
      3,
      "İki",
      "Kart",
      "Workspace",
    ]);
  });

  it("adım yoksa oran yok, son araç adımı yazar", () => {
    const member: MemberActivity = {
      open: true,
      running: true,
      lastOutput: null,
      steps: [{ id: "a", tool: "Bash", argument: "npm test", text: "", done: false, time: "" }],
    };
    const g = progress(undefined, member);
    expect(g.toplam).toBeNull();
    expect(g.simdi).toBe("Bash · npm test");
  });
});

describe("boştaki kart", () => {
  it("son iş ve boşa düştüğü an (en geç kayıt)", () => {
    const b = idleInfo(
      {
        open: true,
        running: false,
        lastOutput: null,
        lastDelivery: "2026-12-03T10:00:00Z",
        task: { title: "Eski iş", time: "2026-12-03T09:00:00Z" },
        steps: [{ id: "x", text: "m", done: true, time: "2026-12-03T10:05:00Z" }],
      },
      undefined,
    );
    expect(b.sonIs).toBe("Eski iş");
    expect(b.beri).toBe(Date.parse("2026-12-03T10:05:00Z"));
  });

  it("süre metni dakika ölçeğinde", () => {
    expect(idleDuration(20_000)).toBe("az önce");
    expect(idleDuration(42 * 60_000)).toBe("42 dk");
    expect(idleDuration(135 * 60_000)).toBe("2 sa");
    expect(idleDuration(50 * 3_600_000)).toBe("2 gün");
  });

  it("rol başına süren iş, bitmiş işten önce gelir", () => {
    const r = roleTasks([
      is({ no: 1, done: true, basladi: 5 }),
      is({ no: 2, done: false, basladi: 1 }),
      is({ no: 3, role: "calisan2", done: true }),
    ]);
    expect(r.calisan1?.no).toBe(2);
    expect(r.calisan2?.no).toBe(3);
  });
});

/** Dosyanın src içindeki içe aktarmaları (göreli ve "@/"), uzantı çözülmüş; paketler atlanır. */
function imports(file: string): string[] {
  const source = readFileSync(file, "utf8");
  const paths = [...source.matchAll(/(?:import|from)\s*(?:type\s+)?["']([^"']+)["']/g)]
    .filter((m) => !/import\s+type\b/.test(source.slice(Math.max(0, m.index - 200), m.index + 12)))
    .map((m) => m[1]!);
  const result: string[] = [];
  for (const y of paths) {
    const base = y.startsWith("@/")
      ? resolve(SRC, y.slice(2))
      : y.startsWith(".")
        ? resolve(dirname(file), y)
        : null;
    if (!base) continue;
    const found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
      .map((e) => base + e)
      .find(existsSync);
    if (found) result.push(found);
  }
  return result;
}

describe("boştaki kart kare saatine bağlanmaz", () => {
  it("bosta-govdesi içe aktarma ağacında kare saati ve yüz motoru yok", () => {
    const entry = resolve(SRC, "components/team/idle-body.tsx");
    const seen = new Set<string>();
    const order = [entry];
    while (order.length) {
      const d = order.pop()!;
      if (seen.has(d)) continue;
      seen.add(d);
      order.push(...imports(d));
    }
    const names = [...seen].map((d) => d.replace(/\\/g, "/"));
    expect(names.length).toBeGreaterThan(1);
    for (const forbidden of ["kare-saati", "yuz-motoru", "yuz-3b", "ajan-yuzu"])
      expect(names.some((a) => a.includes(`/yuz/${forbidden}`))).toBe(false);
  });

  it("boştaki gövde tuval (canlı yüz) çizmez, durağan siluet çizer", async () => {
    const { IdleBody } = await import("@/components/team/idle-body");
    const html = renderToStaticMarkup(
      createElement(IdleBody, {
        kapali: false,
        bilgi: {
          sonIs: "Kartlar",
          proje: "Workspace",
          beri: Date.now() - 42 * 60_000,
          teslim: null,
          acik: null,
        },
      }),
    );
    expect(html).not.toContain("<canvas");
    expect(html).toContain('data-uyuyan-siluet="bosta"');
    expect(html).toContain("42 dk boşta");
    expect(html).toContain("Kartlar");
    expect(html).not.toContain("data-teslim");
    // teslim etmiş üye: aynı sakin gövde, küçük ikincil ibare (uyarı tonu yok)
    const delivered = renderToStaticMarkup(
      createElement(IdleBody, {
        kapali: false,
        bilgi: {
          sonIs: "Kartlar",
          proje: "Workspace",
          beri: Date.now(),
          teslim: "Teslim etti · incelemede",
          acik: null,
        },
      }),
    );
    expect(delivered).toContain('data-uyuyan-siluet="bosta"');
    expect(delivered).toMatch(/data-teslim[^>]*text-terminal-muted/);
    // turu bitmiş açık görev: "Açık görev:" başlığı, işaretsiz küçük satır (bitmiş gibi okunmasın)
    const open = renderToStaticMarkup(
      createElement(IdleBody, {
        kapali: false,
        bilgi: {
          sonIs: "Koyunlar büyür",
          proje: "koyun-coin",
          beri: Date.now(),
          teslim: null,
          acik: {
            label: "Görev açık · başlamadı",
            line: "#244 · 0/5 adım · teslim yok",
            short: "#244 · teslim yok",
          },
        },
      }),
    );
    expect(open).toContain("Açık görev: ");
    expect(open).toContain("#244 · 0/5 adım · teslim yok");
    expect(open).not.toContain("data-teslim");
    expect(open).not.toContain("Son iş");
    expect(delivered).toContain("Teslim etti · incelemede");
    expect(delivered).not.toContain("terminal-onay");
  });

  it("ekip kartı boştayken ışık katmanını ve canlı yüzü kurmaz", () => {
    const source = readFileSync(resolve(SRC, "components/team/team-view.tsx"), "utf8");
    expect(source).toMatch(/\{!calm && <CardLight/);
    // Canlı yüz yalnız çalışan ve bekleyen gövdede; boştaki gövdeye yüz verilmez.
    const idle = source.slice(
      source.indexOf("{calm && !termView && ("),
      source.indexOf("{calm && !termView && (") + 400,
    );
    expect(idle).toContain("<IdleBody");
    expect(idle).not.toContain("AgentFace");
    expect(source).toMatch(/state === "calisiyor" && \(\s*<WorkerBody/);
  });
});

describe("bağlam dökümü", () => {
  it("ekip etkinliği kancası koordinatörün dökümünü karta geçirir", () => {
    const source = readFileSync(resolve(SRC, "components/team/use-team-activity.ts"), "utf8");
    expect(source).toMatch(/contextDump\?: TeamContextDump/);
    expect(source).toMatch(/u\?\.contextDump \? \{ contextDump: u\.contextDump \}/);
  });
});
