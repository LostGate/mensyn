// Bayat iş kuralı: sahibi boşta + 3 sa ilerleme yok → yarıda; çalışırken, ağır işte, izin/cevap
// beklerken ve cevapsız soruda kapanmaz.
import { describe, expect, it } from "vitest";
import { STALE_TASK_MS, type StaleTaskInput, type StaleMember, staleTasks } from "./bayat-is";

const HOUR = 60 * 60_000;
const NOW = Date.parse("2026-12-03T12:00:00Z");

const task = (o: Partial<StaleTaskInput> = {}): StaleTaskInput => ({
  no: 97,
  role: "calisan6",
  status: "calisiyor",
  givenAt: NOW - 5 * HOUR,
  updatedAt: NOW - 4 * HOUR,
  ...o,
});
const idle = (o: Partial<StaleMember> = {}): StaleMember => ({
  calisiyor: false,
  bekliyor: false,
  sonEtkinlik: NOW - 4 * HOUR,
  yapilacakZamani: null,
  ...o,
});
const compute = (
  tasks: StaleTaskInput[],
  member: StaleMember | undefined = idle(),
  heavy: string[] = [],
) => staleTasks(tasks, { calisan6: member }, new Set(heavy), NOW);

describe("bayat iş", () => {
  it("sahibi boşta ve 3 saattir ilerleme yok → yarıda (verildi/calisiyor)", () => {
    const r = compute([task(), task({ no: 98, status: "verildi", role: "calisan6" })]);
    expect(r.map((x) => x.no)).toEqual([97, 98]);
    expect(r[0]).toMatchObject({ lastProgress: NOW - 4 * HOUR, idleMs: 4 * HOUR });
  });

  it("eşiğin altında kapanmaz; eşikte kapanır", () => {
    const least = NOW - STALE_TASK_MS + 60_000;
    expect(compute([task({ updatedAt: least })], idle({ sonEtkinlik: least }))).toEqual([]);
    const full = NOW - STALE_TASK_MS;
    expect(compute([task({ updatedAt: full })], idle({ sonEtkinlik: full }))).toHaveLength(1);
  });

  it("sahibi çalışırken kapanmaz (tur sürüyor)", () => {
    expect(compute([task()], idle({ calisiyor: true }))).toEqual([]);
  });

  it("izin ya da Direktör'ün cevabını beklerken kapanmaz", () => {
    expect(compute([task()], idle({ bekliyor: true }))).toEqual([]);
  });

  it("ağır işi (sürüyor ya da sırada) varken kapanmaz", () => {
    expect(compute([task()], idle(), ["calisan6"])).toEqual([]);
  });

  it("son terminal etkinliği ya da yapılacaklar listesi değişikliği ilerleme sayılır", () => {
    expect(compute([task()], idle({ sonEtkinlik: NOW - HOUR }))).toEqual([]);
    expect(compute([task()], idle({ yapilacakZamani: NOW - HOUR }))).toEqual([]);
    // İş verilmeden önceki liste bu işin ilerlemesi değildir.
    expect(compute([task()], idle({ yapilacakZamani: NOW - 6 * HOUR }))).toHaveLength(1);
  });

  it("cevapsız soruda (bekliyor) süre işlemez; cevaplandıysa işler", () => {
    expect(compute([task({ status: "bekliyor", updatedAt: NOW - 30 * HOUR })])).toEqual([]);
    expect(
      compute([
        task({ status: "bekliyor", questionAnsweredAt: NOW - 4 * HOUR, updatedAt: NOW - 4 * HOUR }),
      ]),
    ).toHaveLength(1);
  });

  it("üye durumu bilinmiyorsa ya da iş kapalıysa dokunulmaz", () => {
    expect(staleTasks([task()], {}, new Set(), NOW)).toEqual([]);
    for (const status of ["teslim", "onay", "yarida"])
      expect(compute([task({ status: status, updatedAt: NOW - 50 * HOUR })])).toEqual([]);
  });
});
