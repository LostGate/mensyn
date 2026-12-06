import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { TeamActivity } from "@workspace/db";
import {
  ACTIVITY_STALE_MS,
  TASK_LEDGER_FILE,
  heavyName,
  heavyInputs,
  workStatus,
  collectProgress,
  memberInputs,
} from "./task-progress-data";

const root = mkdtempSync(join(tmpdir(), "ws-gidisat-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const NOW = Date.parse("2026-11-30T12:00:00Z");
const MINUTES = 60_000;

const activity = (time: number): TeamActivity => ({
  updated: new Date(time).toISOString(),
  members: {
    calisan1: {
      open: true,
      running: true,
      lastOutput: null,
      action: { kind: "test", detail: "vitest", time: new Date(time).toISOString() },
      todo: {
        complete: 2,
        total: 4,
        ongoing: "Arayüzü yazıyor",
        time: new Date(time).toISOString(),
      },
    },
    calisan2: { open: true, running: false, lastOutput: null },
  },
});

describe("iş gidişatı veri toplayıcı", () => {
  it("bayat etkinlik üye durumunu bilinmez yapar", () => {
    expect(memberInputs(activity(NOW - ACTIVITY_STALE_MS - 1), NOW)).toEqual({});
    expect(memberInputs(activity(NOW), NOW).calisan1?.todo?.total).toBe(4);
  });

  it("defter + etkinlik + nazik + worktree → iki süren iş, adlar ve kapatma etkisi", () => {
    const folder = join(root, "ekip");
    const ws = join(root, "ws");
    mkdirSync(folder, { recursive: true });
    // calisan2'nin worktree'si: 1 commit'lenmemiş dosya
    const wt = join(ws, ".calisma", "calisan2", "sistem");
    mkdirSync(wt, { recursive: true });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: wt, windowsHide: true });
    writeFileSync(join(wt, "a.txt"), "x");
    const record = (no: number, role: string, status: string, given: number) => ({
      no,
      rol: role,
      koordinator: "koordinator",
      proje: "workspace",
      konu: `Konu ${no}`,
      depo: "sistem",
      durum: status,
      verildi: given,
      guncellendi: given,
      sonuc: null,
      araDurum: null,
      devirNotu: null,
    });
    writeFileSync(
      join(folder, TASK_LEDGER_FILE),
      JSON.stringify({
        surum: 1,
        sonNo: 3,
        isler: [
          record(1, "calisan1", "calisiyor", NOW - 20 * MINUTES),
          record(2, "calisan2", "verildi", NOW - 5 * MINUTES),
          record(3, "calisan3", "teslim", NOW - 50 * MINUTES),
        ],
      }),
    );
    const g = collectProgress({
      klasor: folder,
      workspaceRoot: ws,
      etkinlik: activity(NOW),
      panel: {
        calisan: [{ rol: "calisan1", etiket: "npm test", kalanMs: 3 * MINUTES }],
        sirada: [{ rol: "calisan6", etiket: "render", tahminMs: 9 * MINUTES }],
      },
      now: NOW,
    });
    expect(g.canli).toBe(true);
    expect(g.tasks.map((i) => [i.no, i.role])).toEqual([
      [1, "calisan1"],
      [2, "calisan2"],
      [3, "calisan3"],
    ]);
    const [a, b, c] = g.tasks;
    // teslim edilmiş iş satırda kalır ama "bitti" görünür, sürüyor sayılmaz (#107)
    expect(c!.done).toBe(true);
    expect(g.ongoing).toBe(2);
    expect(a!.asama).toMatchObject({ complete: 2, total: 4 });
    expect(a!.tahmin).not.toBeNull();
    expect(a!.kapat.status).toBe("yarida");
    expect(b!.kapat).toMatchObject({ status: "dikkat", items: ["1 dosya kaydedilmemiş"] });
    expect(g.sahipsizAgir.map((x) => x.label)).toEqual(["render"]);
    expect(g.adlar).toMatchObject({ calisan1: "Pixel", calisan2: "Byte", calisan6: "Mochi" });
  });

  it("olmayan worktree null", () => {
    expect(workStatus(join(root, "yok"), NOW)).toBeNull();
  });
});

describe("ağır iş adı", () => {
  it("komut gösterilmez; türüne göre sade ad, tanınmazsa yalnız ağır iş", () => {
    expect(heavyName("npx vitest run kalite is.test.ts")).toBe("test koşusu");
    expect(heavyName("npx vitest run")).toBe("test koşusu");
    expect(heavyName("blender -b sahne.blend -a")).toBe("render");
    expect(heavyName("npx tsc --noEmit -p apps/web")).toBe("tür denetimi");
    expect(heavyName("npm run build")).toBe("derleme");
    expect(heavyName("node isaretle.mjs", "render")).toBe("render");
    expect(heavyName("node isaretle.mjs")).toBe("ağır iş");
  });

  it("teslim kontrolü depo adıyla; dal adı yerine iş başlığı, yoksa adsız iş", () => {
    expect(heavyName("teslim kontrolü: sistem")).toBe("Teslim kontrolü (Mensyn)");
    expect(heavyName("teslim kontrolü: robot-projesi")).toBe("Teslim kontrolü (robot-projesi)");
    expect(heavyName("kalite-goz-kirp", undefined, "Göz kırpma kalitesi")).toBe(
      "Göz kırpma kalitesi",
    );
    expect(heavyName("kalite-goz-kirp")).toBe("adsız iş");
    expect(heavyName("sahne render ön izlemesi")).toBe("sahne render ön izlemesi");
  });

  it("panel girdisinde üyenin iş başlığı kullanılır", () => {
    const a = heavyInputs(
      { calisan: [{ rol: "calisan5", etiket: "kalite-goz-kirp" }], sirada: [] },
      { calisan5: "Göz kırpma kalitesi" },
    );
    expect(a[0]!.label).toBe("Göz kırpma kalitesi");
  });
});
