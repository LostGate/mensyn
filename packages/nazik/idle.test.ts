import { describe, expect, it } from "vitest";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { IDLE_DEFAULTS, idleSettings, idleWatcher } from "./idle.mjs";

type Example = Record<string, { cpuMs: number; yazma: number }>;
const setting = { bosSn: 240, sahipsizBosSn: 60, bosCpuYuzde: 2, geriAlSn: 30 };

/** 10 sn aralıkla ölçüm dizisi: her adım { cpu: aralıkta harcanan ms, yazma: bayt, ... }. */
function run(
  steps: {
    cpu?: number;
    yazma?: number;
    fresh?: boolean;
    duraklatildi?: boolean;
    ownerDead?: boolean;
  }[],
  a: Partial<typeof setting> = setting,
) {
  const trace = idleWatcher(a);
  let cpu = 0;
  let writing = 0;
  const events: { t: number; event: string }[] = [];
  const example = (fresh?: boolean): Example => ({
    "1": { cpuMs: cpu, yazma: writing },
    ...(fresh ? { "2": { cpuMs: 0, yazma: 0 } } : {}),
  });
  trace.measure(example(), { now: 0 });
  steps.forEach((s, i) => {
    cpu += s.cpu ?? 0;
    writing += s.yazma ?? 0;
    const t = (i + 1) * 10_000;
    const r = trace.measure(example(s.fresh), {
      now: t,
      duraklatildi: s.duraklatildi,
      ownerDead: s.ownerDead,
    });
    if (r.event) events.push({ t, event: r.event });
  });
  return { trace, events };
}
const repeat = <T>(n: number, x: T): T[] => Array.from({ length: n }, () => x);

describe("boşta iş izleyicisi", () => {
  it("varsayılan eşik 4 dk; geçersiz ayar varsayılana döner", () => {
    expect(IDLE_DEFAULTS.bosSn).toBe(240);
    expect(idleSettings({ bosSn: "abc", sahipsizBosSn: -1, geriAlSn: 5 })).toEqual({
      ...IDLE_DEFAULTS,
      geriAlSn: 5,
    });
  });

  it("CPU'suz ve çıktısız iş tam 4 dk sonra slotu bırakır, bir kez", () => {
    const { events } = run(repeat(30, {}));
    expect(events).toEqual([{ t: 240_000, event: "birak" }]);
  });

  it("çalışan uzun iş (CPU) ya da yalnız çıktı veren iş bırakmaz", () => {
    expect(run(repeat(60, { cpu: 5_000 })).events).toEqual([]);
    expect(run(repeat(60, { cpu: 0, yazma: 40 })).events).toEqual([]);
    // yeni doğan alt süreç de etkinlik
    expect(run(repeat(60, {}).map((s, i) => (i % 20 === 0 ? { fresh: true } : s))).events).toEqual(
      [],
    );
  });

  it("eşiğin altındaki CPU boşta sayılır (aralık başına %2: 200 ms / 10 sn); kısa etkinlik sayacı sıfırlar", () => {
    expect(run(repeat(24, { cpu: 150 })).events).toEqual([{ t: 240_000, event: "birak" }]);
    // 3 dk boşta, bir aralık etkin, sonra yeniden 4 dk boşta
    const { events } = run([...repeat(18, {}), { cpu: 3000 }, ...repeat(24, {})]);
    expect(events).toEqual([{ t: 430_000, event: "birak" }]);
  });

  it("boş örnek (ağaç kapanırken, sorgu boş) boşta sayılmaz; önceki örnek taban kalır", () => {
    const trace = idleWatcher({ ...setting, bosSn: 2 });
    trace.measure({ "1": { cpuMs: 100, yazma: 0 } }, { now: 0 });
    trace.measure({ "1": { cpuMs: 900, yazma: 0 } }, { now: 1_000 });
    expect(trace.measure({}, { now: 3_500 }).event).toBeNull(); // yavaş sorgu, iş bitiyor
    expect(trace.measure({}, { now: 6_000 }).event).toBeNull();
    // ölçüm dönünce aradaki CPU sayılır: etkin
    expect(trace.measure({ "1": { cpuMs: 4_000, yazma: 0 } }, { now: 7_000 })).toMatchObject({
      event: null,
      idleSince: null,
    });
    // gerçekten boş iş yine bırakır
    trace.measure({ "1": { cpuMs: 4_000, yazma: 0 } }, { now: 8_000 });
    expect(trace.measure({ "1": { cpuMs: 4_000, yazma: 0 } }, { now: 10_000 }).event).toBe("birak");
  });

  it("duraklatılmış (askıdaki) iş boşta sayılmaz", () => {
    expect(run(repeat(40, { duraklatildi: true })).events).toEqual([]);
  });

  it("başlatan oturum kapalıysa eşik 1 dk", () => {
    const { events } = run(repeat(10, { ownerDead: true }));
    expect(events).toEqual([{ t: 60_000, event: "birak" }]);
  });

  it("bırakan iş 30 sn kesintisiz etkin olunca geri alır; kısa sıçrama geri aldırmaz", () => {
    const { events } = run([
      ...repeat(24, {}),
      { cpu: 2000 },
      {},
      { cpu: 2000 },
      { cpu: 2000 },
      { cpu: 2000 },
    ]);
    expect(events).toEqual([
      { t: 240_000, event: "birak" },
      { t: 290_000, event: "geriAl" },
    ]);
  });
});
