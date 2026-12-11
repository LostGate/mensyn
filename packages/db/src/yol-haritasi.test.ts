import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { exampleMigrationsFolder } from "./migrations";
import type { Db } from "./client";
import {
  openPathRecords,
  stageTransitions,
  stageMove,
  progressHistory,
  entryOpen,
  entryClose,
  pathMaps,
  pathMap,
  pathRecordAdd,
  pathRecordClose,
  pathSummary,
  type PathStage,
  type PathMap,
} from "./yol-haritasi";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ws-yol-"));
  const o = openDatabase({
    path: join(dir, "test.db"),
    migrationsFolder: exampleMigrationsFolder(),
  });
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

const T = (s: string) => new Date(s);

describe("yol haritası örnek verisi (test-fixtures)", () => {
  it("robot-projesi: toplam 19, kapanan 6, şu anki aşama 3", () => {
    const h = pathMap(db, "robot-projesi")!;
    const o = pathSummary(h);
    expect(o.total).toBe(19);
    expect(o.kapanan).toBe(6);
    expect(o.asamaSayisi).toBe(6);
    expect(o.suAnki).toEqual({ sira: 3, name: "Aşama 3", kapanan: 3, total: 4 });
    expect(o.sonHareket).toBe("2026-11-30T09:00:00.000Z");
    expect(h.asamalar[0]!.sahip).toBe("yonetici");
    expect(h.asamalar[0]!.items[0]!.id).toBe("robot-projesi:1.1");
    expect(pathMaps(db).map((x) => x.project)).toContain("workspace");
    expect(pathMap(db, "yok")).toBeNull();
  });
});

describe("ilerlemeGecmisi", () => {
  it("tarihsiz kapalı baştan beri sayılır, tarihliler kendi gününde artar", () => {
    const h = pathMap(db, "robot-projesi")!;
    const g = progressHistory(h, { gun: 3, now: T("2026-12-01T12:00:00Z") });
    expect(g).toHaveLength(4);
    // 28 Kasım: yalnız tarihsiz 3 kapalı; 29: +2; 30: +1; 1 Aralık: aynı.
    expect(g[0]).toBeCloseTo(3 / 19);
    expect(g[1]).toBeCloseTo(5 / 19);
    expect(g[2]).toBeCloseTo(6 / 19);
    expect(g[3]).toBeCloseTo(6 / 19);
  });
});

describe("maddeKapat / asamaTasi", () => {
  it("son madde kapanınca aşama biter, sıradaki başlar", () => {
    const now = T("2026-12-03T10:00:00Z");
    entryClose(db, "optimizasyon", 1, 1, { isNo: 7, now });
    const h = pathMap(db, "optimizasyon")!;
    expect(h.asamalar[0]).toMatchObject({ status: "bitti", done: now.toISOString() });
    expect(h.asamalar[0]!.items[0]).toMatchObject({ kapali: true, isNo: 7 });
    expect(h.asamalar[1]).toMatchObject({ status: "suruyor", basladi: now.toISOString() });
    expect(stageTransitions(h, T("2026-12-01T00:00:00Z")).map((x) => x.kind)).toEqual([
      "bitti",
      "basladi",
    ]);
    entryOpen(db, "optimizasyon", 1, 1);
    const h2 = pathMap(db, "optimizasyon")!;
    expect(h2.asamalar[0]).toMatchObject({ status: "suruyor", done: null });
    expect(h2.asamalar[0]!.items[0]).toMatchObject({ kapali: false, done: null });
  });

  it("açık maddeyle bitirme uyarı döner", () => {
    const r = stageMove(db, "robot-projesi", 2, "bitir", T("2026-12-03T10:00:00Z"));
    expect(r.warning).toMatch(/3 açık/);
    expect(pathMap(db, "robot-projesi")!.asamalar[1]!.status).toBe("bitti");
    expect(stageMove(db, "robot-projesi", 4, "beklet")).toEqual({});
    expect(pathMap(db, "robot-projesi")!.asamalar[3]!.status).toBe("beklemede");
    expect(() => entryClose(db, "robot-projesi", 9, 1)).toThrow();
  });
});

describe("yol kayıtları", () => {
  it("takildi 14 günden sonra düşer, karar kalır; kapatılınca gider", () => {
    const now = T("2026-12-20T00:00:00Z");
    const a = openPathRecords(db, now);
    // Tohumdaki takildi kayıtları 14 günden eski; kararlar durur.
    expect(a.every((k) => k.kind === "karar")).toBe(true);
    expect(a).toHaveLength(6);
    const id = pathRecordAdd(db, {
      project: "robot-projesi",
      kind: "takildi",
      text: " yeni  engel ",
      now,
    });
    expect(id).toBe("robot-projesi:k3");
    expect(openPathRecords(db, T("2026-12-30T00:00:00Z")).some((k) => k.id === id)).toBe(true);
    expect(openPathRecords(db, T("2027-01-04T00:00:01Z")).some((k) => k.id === id)).toBe(false);
    pathRecordClose(db, id, now);
    expect(openPathRecords(db, now).some((k) => k.id === id)).toBe(false);
    expect(() => pathRecordClose(db, "yok")).toThrow();
  });
});

describe("asamaGecisleri: tarihsiz aşama", () => {
  it("biten aşama son maddesinde biter, süren aşama önceki bitişte başlar", () => {
    const m = (order: number, done: string | null) => ({
      id: `x:${order}`,
      sira: order,
      text: "m",
      kapali: done !== null,
      done: done,
      isNo: null,
    });
    const a = (
      order: number,
      status: PathStage["status"],
      items: PathStage["items"],
    ): PathStage => ({
      id: `x:${order}`,
      sira: order,
      name: `A${order}`,
      olcut: null,
      sahip: "ekip",
      status: status,
      basladi: null,
      done: null,
      sonHareket: null,
      items: items,
    });
    const h: PathMap = {
      project: "x",
      hedef: "h",
      asamalar: [
        a(1, "bitti", [m(1, "2026-11-10T10:00:00Z"), m(2, "2026-11-20T10:00:00Z")]),
        a(2, "suruyor", [m(1, "2026-11-25T10:00:00Z"), m(2, null)]),
        a(3, "sirada", [m(1, null)]),
      ],
    };
    expect(stageTransitions(h, T("2026-11-01T00:00:00Z"))).toEqual([
      { tarih: "2026-11-20T10:00:00Z", asama: "A1", kind: "bitti" },
      { tarih: "2026-11-20T10:00:00Z", asama: "A2", kind: "basladi" },
    ]);
  });
});
