import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import {
  targetSlots,
  stepSlots,
  testSlotFor,
  busyMembers,
  measure,
  dynamicSlots,
  slotLine,
  loadBetween,
} from "./dynamic-slot.mjs";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import {
  enqueue,
  slotDecision,
  entries,
  currentSlots,
  configSlots,
  updateEntry,
} from "./queue.mjs";

const GB = 2 ** 30;
const calm = { cores: 16, freeGB: 16, running: 0, cpuLoad: 40, hot: null };

describe("targetSlots", () => {
  it("aktif çalışan sayısıyla orantılı, alt sınır 1", () => {
    expect(targetSlots({ ...calm, active: 0 }).target).toBe(1);
    expect(targetSlots({ ...calm, active: 1 }).target).toBe(1);
    expect(targetSlots({ ...calm, active: 3 }).target).toBe(2);
    expect(targetSlots({ ...calm, active: 6 }).target).toBe(4);
  });

  it("üst sınır çekirdek ve boş RAM", () => {
    const t = targetSlots({ ...calm, active: 10 });
    expect(t.target).toBe(4); // 16 çekirdek / 4
    expect(t.sinir).toBe("16 çekirdek");
    expect(targetSlots({ ...calm, active: 10, cores: 32 }).target).toBe(6);
    // 6 GB boş, 3 GB rezerv, iş başı 1,5 GB → çalışan 1 + 2
    const r = targetSlots({ ...calm, active: 10, cores: 32, freeGB: 6, running: 1 });
    expect(r.target).toBe(3);
    expect(r.sinir).toMatch(/boş RAM/);
    expect(targetSlots({ ...calm, active: 10 }, { slotEnCok: 2 }).target).toBe(2);
  });

  it("sıcak, RAM az ve CPU yükü baskı; CPU yüksekken artış durur", () => {
    expect(targetSlots({ ...calm, active: 6, hot: "98 °C" }).baski).toMatchObject({ tur: "sicak" });
    expect(targetSlots({ ...calm, active: 6, freeGB: 2 }).baski).toMatchObject({ tur: "ram" });
    expect(targetSlots({ ...calm, active: 6, cpuLoad: 99 }).baski).toMatchObject({ tur: "cpu" });
    const busy = targetSlots({ ...calm, active: 6, cpuLoad: 93 });
    expect(busy.baski).toBeNull();
    expect(busy.artisDurur).toMatch(/%93/);
  });
});

describe("stepSlots (histerezis)", () => {
  const t = (over: object) => ({
    target: 4,
    talep: 4,
    sinir: null,
    baski: null,
    artisDurur: null,
    ...over,
  });

  it("ilk durum ayardaki sabit slottan (≤ hedef) başlar", () => {
    expect(stepSlots(null, t({}), 0, { slot: 2 }).cpu).toBe(2);
    expect(stepSlots(null, t({ target: 1 }), 0, { slot: 2 }).cpu).toBe(1);
  });

  it("artış +1 adımla ve hedef 30 sn yüksek kalınca", () => {
    let s: { cpu: number; [k: string]: unknown } = { cpu: 2, changedAt: 0, at: 0 };
    s = { ...stepSlots(s, t({}), 1000), at: 1000 };
    expect(s.cpu).toBe(2); // yeni yükseldi, bekliyor
    s = { ...stepSlots(s, t({}), 20_000), at: 20_000 };
    expect(s.cpu).toBe(2);
    s = { ...stepSlots(s, t({}), 31_000), at: 31_000 };
    expect(s.cpu).toBe(3);
    s = { ...stepSlots(s, t({}), 40_000), at: 40_000 };
    expect(s.cpu).toBe(3); // bir sonraki adım için yine 30 sn
    s = { ...stepSlots(s, t({}), 61_000), at: 61_000 };
    expect(s.cpu).toBe(4);
    s = { ...stepSlots(s, t({}), 200_000), at: 200_000 };
    expect(s.cpu).toBe(4); // hedefte durur
  });

  it("hedef bir an düşerse artış sayacı sıfırlanır (zıplama yok)", () => {
    let s: { cpu: number; [k: string]: unknown } = { cpu: 2, changedAt: 0, at: 0 };
    s = { ...stepSlots(s, t({}), 1000), at: 1000 };
    s = { ...stepSlots(s, t({ target: 2 }), 15_000), at: 15_000 };
    s = { ...stepSlots(s, t({}), 32_000), at: 32_000 };
    expect(s.cpu).toBe(2);
  });

  it("sıcakta 10 sn'de bir −1, en az 1; CPU yükünde yalnız 60 sn sürerse ve 2'nin altına inmez", () => {
    const hot = t({ baski: { tur: "sicak", neden: "CPU sıcak (98 °C)" }, artisDurur: "x" });
    let s: { cpu: number; [k: string]: unknown } = { cpu: 4, changedAt: 0, at: 0 };
    s = { ...stepSlots(s, hot, 10_000), at: 10_000 };
    expect(s.cpu).toBe(3);
    s = { ...stepSlots(s, hot, 15_000), at: 15_000 };
    expect(s.cpu).toBe(3);
    for (let now = 20_000; now <= 60_000; now += 10_000) s = { ...stepSlots(s, hot, now), at: now };
    expect(s.cpu).toBe(1);
    const cpu = t({ baski: { tur: "cpu", neden: "CPU yükü %99" }, artisDurur: "x" });
    s = { cpu: 4, changedAt: 0, at: 0 };
    s = { ...stepSlots(s, cpu, 30_000), at: 30_000 };
    expect(s.cpu).toBe(4);
    for (let now = 40_000; now <= 300_000; now += 10_000)
      s = { ...stepSlots(s, cpu, now), at: now };
    expect(s.cpu).toBe(2);
  });

  it("talep düşünce 60 sn sonra adım adım azalır; baskı kalkınca yeniden artar", () => {
    let s: { cpu: number; [k: string]: unknown } = { cpu: 4, changedAt: 0, at: 0 };
    s = { ...stepSlots(s, t({ target: 2 }), 1000), at: 1000 };
    expect(s.cpu).toBe(4);
    s = { ...stepSlots(s, t({ target: 2 }), 61_000), at: 61_000 };
    expect(s.cpu).toBe(3);
    s = { ...stepSlots(s, t({ target: 2 }), 121_000), at: 121_000 };
    expect(s.cpu).toBe(2);
  });
});

describe("ölçüler", () => {
  it("test slotu CPU slotuyla ölçeklenir", () => {
    expect([1, 2, 3, 4, 6].map((n) => testSlotFor(n))).toEqual([1, 2, 3, 3, 5]);
    expect(testSlotFor(4, { testOran: 0.5 })).toBe(2);
  });

  it("aktif çalışan: farkındalıkta çalışan üyeler + sırada işi olan roller", () => {
    const dir = mkdtempSync(join(tmpdir(), "dinamik-slot-"));
    const now = Date.parse("2026-12-06T02:00:00Z");
    const aw = join(dir, "awareness.json");
    const iso = (ms: number) => new Date(ms).toISOString();
    writeFileSync(
      aw,
      JSON.stringify({
        updated: iso(now - 5000),
        members: [
          { id: "calisan1", status: "calisiyor", lastActivity: iso(now - 1000) },
          { id: "calisan2", status: "bosta", lastActivity: iso(now - 1000) },
          { id: "calisan3", status: "waiting", lastActivity: iso(now - 1000) },
          { id: "calisan4", status: "calisiyor", lastActivity: iso(now - 20 * 60_000) }, // takılı
        ],
      }),
    );
    expect(busyMembers(aw, now)).toEqual(["calisan1"]);
    expect(busyMembers(aw, now + 10 * 60_000)).toEqual([]); // görünüm eski
    const m = measure({
      queue: [
        { rol: "calisan1", basladi: "x" },
        { rol: "calisan3" },
        { pid: 9 },
        { rol: "calisan5", basladi: "x", birakti: "y" }, // slotu bırakmış: sayılmaz
      ],
      awarenessPath: aw,
      now,
      cores: 16,
      freeBytes: 8 * GB,
      times: { idle: 0, total: 0 },
    });
    expect(m).toMatchObject({ active: 3, running: 1, cores: 16, freeGB: 8 });
  });

  it("CPU yükü iki örnek arasından", () => {
    expect(loadBetween({ idle: 0, total: 0 }, { idle: 25, total: 100 })).toBe(75);
    expect(loadBetween(null, { idle: 1, total: 2 })).toBeNull();
  });

  it("slot satırı nedeni gösterir", () => {
    expect(
      slotLine({
        cpu: 4,
        slot: 4,
        gpu: 0,
        gpuSlot: 1,
        testSlot: 3,
        oto: { neden: "6 aktif çalışan" },
      }),
    ).toBe("ağır iş slotu: CPU 4/4 · GPU 0/1 · test en çok 3 · otomatik: 6 aktif çalışan");
    expect(slotLine({ cpu: 1, slot: 2, gpu: 0, gpuSlot: 1, testSlot: 2 })).toMatch(
      /sabit \(ayar\)$/,
    );
  });
});

describe("sırayla uçtan uca", () => {
  const metrics = {
    cores: 16,
    freeBytes: 16 * GB,
    awarenessPath: "yok.json",
    times: { idle: 0, total: 0 },
  };

  it("6 rol iş bekleyince slot adım adım büyür, yeni işler başlar; çalışan iş sıcakta kesilmez", () => {
    const dir = mkdtempSync(join(tmpdir(), "dinamik-sira-"));
    const cfg = { otoSlot: true, slot: 1 };
    const files = Array.from({ length: 6 }, (_, i) =>
      enqueue({ pid: 100 + i, cmd: `tsc ${i}`, rol: `calisan${i + 1}` }, dir),
    );
    let now = 1_000_000;
    const tick = () => {
      const s = dynamicSlots({ dir, cfg, queue: entries(dir), now, ...metrics });
      for (const f of files) {
        const k = slotDecision(entries(dir), f, s, false, now);
        if (k.basla && !entries(dir).find((g) => g.dosya === f)?.basladi)
          updateEntry(f, { basladi: new Date(now).toISOString() });
      }
      return s;
    };
    const seen: number[] = [];
    for (let i = 0; i < 40; i++, now += 5000) seen.push(tick().cpu);
    expect(seen[0]).toBe(1);
    expect(Math.max(...seen)).toBe(4);
    // tekdüze büyür, +1 adımla
    for (let i = 1; i < seen.length; i++) expect(seen[i] - seen[i - 1]).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < seen.length; i++) expect(seen[i] - seen[i - 1]).toBeLessThanOrEqual(1);
    const running = () => entries(dir).filter((g) => g.basladi).length;
    expect(running()).toBe(4);
    // çalışan işlerden biri sıcak: slot iner ama başlamış iş başlamış kalır
    updateEntry(files[0], { sicak: "98 °C" });
    for (let i = 0; i < 10; i++, now += 10_000) tick();
    const s = dynamicSlots({ dir, cfg, queue: entries(dir), now, ...metrics });
    expect(s.cpu).toBe(1);
    expect(s.oto.neden).toMatch(/baskı: CPU sıcak \(98 °C\) \(slot azalır\)/);
    expect(running()).toBe(4);
    expect(slotDecision(entries(dir), files[5], s, false, now).basla).toBe(false);
  });

  it("otoSlot yoksa sabit slot (eski davranış); salt okuma durumu ilerletmez", () => {
    const dir = mkdtempSync(join(tmpdir(), "dinamik-sabit-"));
    expect(currentSlots({ slot: 2, testSlot: 2 }, { dir })).toEqual({ cpu: 2, gpu: 1, test: 2 });
    const setting = join(dir, "nazik.json");
    writeFileSync(setting, JSON.stringify({ otoSlot: true, slot: 2, gpuSlot: 1 }));
    const a = configSlots(setting);
    expect(a.gpu).toBe(1);
    expect(a.oto.aktif).toBeGreaterThanOrEqual(0);
    const b = currentSlots({ otoSlot: true }, { dir: join(dir, "bos"), write: false });
    expect(b.cpu).toBeGreaterThanOrEqual(1);
  });
});
