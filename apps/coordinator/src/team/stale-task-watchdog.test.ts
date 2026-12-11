// Bayat iş bekçisi + defter: boşta + 3 sa → yarıda (neden deftere, koordinatöre tek satır);
// çalışırken / cevapsız soruda kapanmaz; is ara / is teslim ile yeniden açılır; ekip durum'da görünür.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { courseCompute } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { run, type Environment } from "../cli/task";
import { type WatcherMember, staleTaskTick } from "./stale-task-watchdog";
import type { MergedBranch } from "./merged-open-task";
import { progressText } from "./progress-text";
import {
  LedgerError,
  type TaskRecord,
  closeStaleTasks,
  readLedger,
  writeStatus,
  assignTask,
} from "./task-ledger";

const SA = 60 * 60_000;
const T0 = Date.parse("2026-12-02T12:51:00Z");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "bayat-is-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const ver = (time = T0, o: { devam?: boolean; konu?: string } = {}) =>
  assignTask(dir, {
    role: "calisan6",
    coordinator: "koordinator-workspace",
    project: "workspace",
    topic: o.konu ?? "bayat-is",
    repo: "sistem",
    followUp: o.devam ?? false,
    title: "Bayat işi yarıda kapat",
    time: time,
  }).task;

const member = (o: Partial<WatcherMember> = {}): WatcherMember => ({
  id: "calisan6",
  open: true,
  lastOutputAt: T0,
  ...o,
});

function tick(
  now: number,
  o: {
    uye?: WatcherMember;
    bagli?: boolean;
    heavy?: string[];
    idle?: Map<number, number>;
    merged?: (task: TaskRecord) => MergedBranch | null;
  } = {},
) {
  const notifications: { task: TaskRecord; text: string; silent: boolean; general?: boolean }[] =
    [];
  const closing = staleTaskTick({
    stateDir: dir,
    bagli: () => o.bagli ?? true,
    members: () => [o.uye ?? member()],
    heavyRoles: () => new Set(o.heavy ?? []),
    workMs: 10_000,
    notify: (task, text, silent, general) =>
      notifications.push({ task: task, text: text, silent, ...(general ? { general } : {}) }),
    ...(o.idle ? { idleNotified: o.idle } : {}),
    ...(o.merged ? { merged: o.merged } : {}),
    now: () => now,
  });
  return { kapanan: closing, bildirimler: notifications };
}

const record = (no: number) => readLedger(dir).tasks.find((i) => i.no === no)!;

function cli(argv: string[], now: number) {
  const out: string[] = [];
  const err: string[] = [];
  const o: Environment = {
    stateDir: dir,
    rol: "calisan6",
    now: () => now,
    stdin: () => "",
    out: (s) => out.push(s),
    err: (s) => err.push(s),
  };
  return { kod: run(argv, o), out, err };
}

describe("bayat iş bekçisi", () => {
  it("sahibi boşta + 3 sa ilerleme yok → yarıda; neden deftere, koordinatöre tek satır", () => {
    const task = ver();
    expect(tick(T0 + 3 * SA - 60_000).kapanan).toEqual([]);
    const { kapanan: closing, bildirimler: notifications } = tick(T0 + 3 * SA);
    expect(closing.map((k) => k.no)).toEqual([task.no]);
    const k = record(task.no);
    expect(k.status).toBe("yarida");
    expect(k.staleClosedAt).toBe(T0 + 3 * SA);
    expect(k.result).toMatch(/^closed midway automatically: owner idle for 3 h, no progress/);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]!.task.coordinator).toBe("koordinator-workspace");
    expect(notifications[0]!.text).not.toContain("\n");
    expect(notifications[0]!.text).toMatch(/^\[#1\] Mochi · Bayat işi yarıda kapat: idle for 3 sa/);
    // İkinci tik aynı işi yeniden bildirmez.
    expect(tick(T0 + 4 * SA).bildirimler).toEqual([]);
  });

  it("açık iş + sahibi 15 dk boşta → işi verene bir kez dikkat bildirimi (2026-12-11; 5 sa değil)", () => {
    const task = ver();
    const idle = new Map<number, number>();
    const MIN = 60_000;
    expect(tick(T0 + 14 * MIN, { idle }).bildirimler).toEqual([]);
    const first = tick(T0 + 15 * MIN, { idle }).bildirimler;
    expect(first).toHaveLength(1);
    expect(first[0]!.silent).toBe(false);
    // genel koordinatöre de gider (2026-12-11: başlamamış görev yalnız proje oturumunda kalıyordu)
    expect(first[0]!.general).toBe(true);
    expect(first[0]!.task.coordinator).toBe("koordinator-workspace");
    expect(first[0]!.text).toMatch(
      /^\[#1\] Mochi · Bayat işi yarıda kapat: has an open task but has been idle for 15 dk/,
    );
    expect(first[0]!.text).not.toContain("\n");
    // Bildirim işi kapatmaz; aynı boşluk tekrar bildirilmez (bekçi 5 dk'da bir döner).
    expect(record(task.no).status).toBe("verildi");
    expect(tick(T0 + 20 * MIN, { idle }).bildirimler).toEqual([]);
    expect(tick(T0 + 60 * MIN, { idle }).bildirimler).toEqual([]);
    // Sahibi çalışırken bildirilmez; ilerleyip yeniden boşa düşerse yeniden bildirilir.
    expect(tick(T0 + 70 * MIN, { idle, uye: member({ busy: true }) }).bildirimler).toEqual([]);
    writeStatus(dir, {
      role: "calisan6",
      status: "calisiyor",
      text: "adım 1",
      time: T0 + 80 * MIN,
    });
    expect(tick(T0 + 90 * MIN, { idle }).bildirimler).toEqual([]);
    expect(tick(T0 + 95 * MIN, { idle }).bildirimler).toHaveLength(1);
    // Kapatma eşiği ayrı: 3 sa'te yarıda kapanır, bilgi (sessiz) satırı gider.
    const closed = tick(T0 + 80 * MIN + 3 * SA, { idle });
    expect(closed.kapanan.map((k) => k.no)).toEqual([task.no]);
    expect(closed.bildirimler).toMatchObject([{ silent: true }]);
  });

  it("boştaki açık görevin dalı main'e girmişse: 'bitmiş görünüyor, kapat?' (Pixel #244)", () => {
    const task = ver();
    const idle = new Map<number, number>();
    const seen: number[] = [];
    const merged = (t: TaskRecord): MergedBranch | null => {
      seen.push(t.no);
      return { branch: "origin/calisan6/bayat-is", base: "main", sha: "a944c47" };
    };
    const out = tick(T0 + 15 * 60_000, { idle, merged }).bildirimler;
    expect(seen).toEqual([task.no]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ silent: false, general: true });
    expect(out[0]!.text).toMatch(
      /^\[#1\] Mochi · Bayat işi yarıda kapat: looks finished but was never submitted — branch origin\/calisan6\/bayat-is is already in main \(a944c47\)/,
    );
    expect(out[0]!.text).toContain(`task close ${task.no} "<reason>"`);
    // denetim hata verirse düz boşta bildirimi
    const idle2 = new Map<number, number>();
    const failing = tick(T0 + 15 * 60_000, {
      idle: idle2,
      merged: () => {
        throw new Error("git yok");
      },
    }).bildirimler;
    expect(failing[0]!.text).toContain("has an open task but has been idle");
  });

  it("15 dk bildirimi: ağır işte, onay beklerken, bağlantı yokken ve teslim edilmiş işte düşmez", () => {
    const task = ver();
    const idle = new Map<number, number>();
    const later = T0 + 30 * 60_000;
    expect(tick(later, { idle, heavy: ["calisan6"] }).bildirimler).toEqual([]);
    expect(tick(later, { idle, uye: member({ action: { kind: "onay" } }) }).bildirimler).toEqual(
      [],
    );
    expect(tick(later, { idle, bagli: false }).bildirimler).toEqual([]);
    writeStatus(dir, { role: "calisan6", status: "teslim", text: "Done: x", time: T0 + 60_000 });
    expect(tick(later, { idle }).bildirimler).toEqual([]);
    expect(record(task.no).status).toBe("teslim");
  });

  it("sahibi çalışırken, ağır işi varken ya da bağlantı yokken kapanmaz", () => {
    ver();
    const later = T0 + 5 * SA;
    expect(tick(later, { uye: member({ busy: true }) }).kapanan).toEqual([]);
    expect(tick(later, { uye: member({ lastOutputAt: later - 2_000 }) }).kapanan).toEqual([]);
    expect(tick(later, { uye: member({ action: { kind: "onay" } }) }).kapanan).toEqual([]);
    expect(tick(later, { heavy: ["calisan6"] }).kapanan).toEqual([]);
    expect(tick(later, { bagli: false }).kapanan).toEqual([]);
    expect(record(1).status).toBe("verildi");
  });

  it("ara durum ilerlemedir: süre ondan başlar", () => {
    ver();
    writeStatus(dir, { role: "calisan6", status: "calisiyor", text: "adım 1", time: T0 + 2 * SA });
    expect(tick(T0 + 4 * SA).kapanan).toEqual([]);
    expect(tick(T0 + 5 * SA).kapanan).toHaveLength(1);
  });

  it("cevapsız soruda kapanmaz; cevap gelince süre cevaptan işler", () => {
    ver();
    writeStatus(dir, { role: "calisan6", status: "bekliyor", text: "hangi eşik?", time: T0 + SA });
    expect(tick(T0 + 30 * SA).kapanan).toEqual([]);
    // Koordinatörün cevabı (aynı işe konusuz mesaj) → soru cevaplandı.
    ver(T0 + 31 * SA, { devam: true });
    expect(record(1).questionAnsweredAt).toBe(T0 + 31 * SA);
    expect(tick(T0 + 33 * SA).kapanan).toEqual([]);
    expect(tick(T0 + 34 * SA).kapanan).toHaveLength(1);
  });

  it("yeni soru önceki cevap kaydını sıfırlar", () => {
    ver();
    writeStatus(dir, { role: "calisan6", status: "bekliyor", text: "s1", time: T0 + SA });
    ver(T0 + 2 * SA, { devam: true });
    writeStatus(dir, { role: "calisan6", status: "bekliyor", text: "s2", time: T0 + 3 * SA });
    expect(record(1).questionAnsweredAt).toBeNull();
    expect(tick(T0 + 20 * SA).kapanan).toEqual([]);
  });

  it("is ara ile yeniden açılır (numarasız ve numaralı)", () => {
    ver();
    tick(T0 + 3 * SA);
    const r = cli(["ara", "kaldığım yerden sürüyorum"], T0 + 4 * SA);
    expect(r.kod).toBe(0);
    const k = record(1);
    expect(k).toMatchObject({ status: "calisiyor", staleClosedAt: null, result: null });
    expect(k.interimStatus).toBe("kaldığım yerden sürüyorum");
    tick(T0 + 7 * SA);
    expect(cli(["ara", "--no", "1", "yine sürüyorum"], T0 + 8 * SA).kod).toBe(0);
    expect(record(1).status).toBe("calisiyor");
  });

  it("is teslim ile yeniden açılıp teslim edilir", () => {
    ver();
    tick(T0 + 3 * SA);
    const r = cli(
      ["teslim", "Bitti: kural · Dosyalar: x\nKanıt: test → geçti\nÖz puan: 5/5"],
      T0 + 9 * SA,
    );
    expect(r.kod).toBe(0);
    expect(record(1)).toMatchObject({ status: "teslim", staleClosedAt: null });
    expect(record(1).result).toMatch(/^Bitti: kural/);
  });

  it("arada rolüne yeni iş verildiyse eski iş yeniden açılmaz", () => {
    ver();
    tick(T0 + 3 * SA);
    const fresh = ver(T0 + 4 * SA, { konu: "baska-is" });
    expect(fresh.no).toBe(2);
    expect(() =>
      writeStatus(dir, {
        role: "calisan6",
        no: 1,
        status: "calisiyor",
        text: "x",
        time: T0 + 5 * SA,
      }),
    ).toThrow(LedgerError);
    // Numarasız ara güncel işe yazılır.
    expect(cli(["ara", "yeni işte"], T0 + 5 * SA).kod).toBe(0);
    expect(record(2).status).toBe("calisiyor");
    expect(record(1).status).toBe("yarida");
  });

  it("yeni iş yüzünden yarıda kalan iş yeniden açılmaz (eski davranış)", () => {
    ver();
    ver(T0 + SA, { konu: "baska-is" });
    expect(() =>
      writeStatus(dir, {
        role: "calisan6",
        no: 1,
        status: "calisiyor",
        text: "x",
        time: T0 + 2 * SA,
      }),
    ).toThrow(/was closed midway/);
  });

  it("aday hesaplandıktan sonra kayıt değiştiyse kapatılmaz", () => {
    const task = ver();
    writeStatus(dir, { role: "calisan6", status: "calisiyor", text: "az önce", time: T0 + 4 * SA });
    const closing = closeStaleTasks(
      dir,
      [{ no: task.no, updatedAt: T0, lastProgress: T0, idleMs: 4 * SA }],
      T0 + 4 * SA,
    );
    expect(closing).toEqual([]);
    expect(record(task.no).status).toBe("calisiyor");
  });

  it("ekip durum (gidişat) yarıda kapanan işi gösterir, süren işlerden düşürür", () => {
    ver();
    tick(T0 + 3 * SA);
    const o = courseCompute({
      tasks: readLedger(dir).tasks,
      members: {},
      agir: [],
      calisma: () => null,
      now: T0 + 4 * SA,
    });
    expect(o.tasks).toEqual([]);
    expect(o.yaridaKalan).toEqual([
      expect.objectContaining({ no: 1, role: "calisan6", topic: "Bayat işi yarıda kapat" }),
    ]);
    const text = progressText(o);
    expect(text).toContain("Closed midway by itself (last 24 h):");
    expect(text).toMatch(/#1 Mochi: Bayat işi yarıda kapat · .* — closed midway automatically/);
    // 24 saatten sonra listeden düşer.
    const later = courseCompute({
      tasks: readLedger(dir).tasks,
      members: {},
      agir: [],
      calisma: () => null,
      now: T0 + 28 * SA,
    });
    expect(later.yaridaKalan).toEqual([]);
  });
});
