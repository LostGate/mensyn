// Dinamik ekip (2026-12-05): çalışan sayısı ve modeli kurulumdan; sabit 6 varsayımı yok.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setupCacheReset, setupResolve } from "./kurulum";
import { MODEL_IDS } from "./models";
import {
  hardTaskWorkers,
  isWorkerId,
  roleLabel,
  teamModelSummary,
  teamRoleList,
  terminalRoleList,
  workerIds,
  workerRole,
} from "./team";
import {
  AGENT_CPU_CORES,
  AGENT_RAM_GB,
  HEAVY_JOB_RAM_GB,
  recommendWorkerCount,
} from "./team-recommendation";

let data: string;
const old = process.env.SETUP_DATA;
const write = (ekip: Record<string, unknown>) => {
  writeFileSync(join(data, "kurulum.json"), JSON.stringify({ ekip }));
  setupCacheReset();
};
beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), "ekip-dinamik-"));
  process.env.SETUP_DATA = data;
  setupCacheReset();
});
afterEach(() => {
  process.env.SETUP_DATA = old;
  setupCacheReset();
  rmSync(data, { recursive: true, force: true });
});

describe("ekip kurulumdan okunur", () => {
  it("sayı değişince rol listesi yeniden başlatmadan değişir", () => {
    write({ calisanSayisi: 3 });
    expect(terminalRoleList().map((r) => r.id)).toEqual(["calisan1", "calisan2", "calisan3"]);
    write({ calisanSayisi: 8 });
    expect(workerIds()).toHaveLength(8);
    expect(teamRoleList().map((r) => r.id)).toEqual(["koordinator", ...workerIds()]);
    write({ calisanSayisi: 12 });
    expect(terminalRoleList().at(-1)?.id).toBe("calisan12");
  });

  it("model çalışan başına: seçim yoksa zor iş çalışanı Fable, diğerleri Opus", () => {
    write({ calisanSayisi: 6, zorIsCalisani: "calisan6" });
    const role = workerRole("calisan6");
    expect(role.model).toBe(MODEL_IDS.fable52);
    expect(workerRole("calisan1").model).toBe(MODEL_IDS.opus);
    // Aynı rol nesnesi yeni seçimi canlı okur (terminal sunucusu nesneyi elinde tutar).
    write({
      calisanSayisi: 6,
      zorIsCalisani: "calisan6",
      modeller: { calisan6: "opus", calisan2: "haiku", calisan3: "sonnet" },
    });
    expect(role.model).toBe(MODEL_IDS.opus);
    expect(workerRole("calisan2").model).toBe(MODEL_IDS.haiku55);
    expect(workerRole("calisan3").model).toBe(MODEL_IDS.sonnet55);
  });

  it("zor iş çalışanları Fable'dakilerdir; hepsi aynı modeldeyse ayrım yok", () => {
    write({ calisanSayisi: 4, modeller: { calisan2: "fable", calisan4: "fable" } });
    expect(hardTaskWorkers()).toEqual(["calisan2", "calisan4"]);
    write({ calisanSayisi: 2, modeller: { calisan1: "fable", calisan2: "fable" } });
    expect(hardTaskWorkers()).toEqual([]);
    write({ calisanSayisi: 3 });
    expect(hardTaskWorkers()).toEqual([]);
  });

  it("model özeti modele göre gruplar", () => {
    write({
      calisanSayisi: 3,
      adlar: { calisan1: "Ada", calisan2: "Bora", calisan3: "Cem" },
      modeller: { calisan3: "fable" },
    });
    expect(teamModelSummary()).toBe("Ada, Bora: Opus 5.5 · Cem: Fable 5.2");
  });

  it("açık kurulum verilince (web) o kurulumun sayısı, adı ve modeli kullanılır", () => {
    write({ calisanSayisi: 6 });
    const { kurulum } = setupResolve({
      ekip: { calisanSayisi: 2, adlar: { calisan2: "Zed" }, modeller: { calisan2: "sonnet" } },
    });
    expect(terminalRoleList(kurulum.ekip)).toEqual([
      { id: "calisan1", label: "Çalışan 1", model: MODEL_IDS.opus, prompt: "calisan" },
      { id: "calisan2", label: "Zed", model: MODEL_IDS.sonnet55, prompt: "calisan" },
    ]);
  });

  it("ekipten çıkmış çalışan kimliği geçerli kalır ve adıyla görünür", () => {
    write({ calisanSayisi: 3, adlar: { calisan9: "Juno" } });
    expect(isWorkerId("calisan9")).toBe(true);
    expect(isWorkerId("calisan12")).toBe(true);
    expect(isWorkerId("calisan13")).toBe(false);
    expect(isWorkerId("calisan0")).toBe(false);
    expect(isWorkerId("koordinator")).toBe(false);
    expect(roleLabel("calisan9")).toBe("Juno");
  });
});

describe("önerilen çalışan sayısı", () => {
  const machine = { totalRamGb: 32, freeRamGb: 18, logicalCores: 16, currentCount: 6 };

  it("ölçüm makinesi (32 GB, 16 çekirdek) en yüksek sayıyı kaldırır", () => {
    const r = recommendWorkerCount(machine);
    expect(r).toMatchObject({ count: 12, limitedBy: "max" });
    // CPU: 16 − %25 ayrılan = 12 çekirdek / ajan payı
    expect(r.byCpu).toBe(Math.floor(12 / AGENT_CPU_CORES));
  });

  it("RAM dar olunca RAM belirler; diğer programların anlık yükü hesaba girer", () => {
    const r = recommendWorkerCount({
      totalRamGb: 16,
      freeRamGb: 9,
      logicalCores: 16,
      currentCount: 6,
    });
    // diğer = 16 − 9 − 6×0,3 = 5,2; bütçe = 16×0,9 − 5,2 − ağır iş payı
    const expected = Math.floor((16 * 0.9 - 5.2 - HEAVY_JOB_RAM_GB) / AGENT_RAM_GB);
    expect(r).toMatchObject({ count: expected, limitedBy: "ram", byRam: expected });
    expect(r.otherRamGb).toBeCloseTo(5.2);
    // Aynı makinede bellek dolunca öneri düşer.
    const busy = recommendWorkerCount({
      totalRamGb: 16,
      freeRamGb: 4,
      logicalCores: 16,
      currentCount: 6,
    });
    expect(busy.count).toBeLessThan(r.count);
  });

  it("az çekirdekte işlemci belirler; küçük makinede en düşük sayı", () => {
    expect(
      recommendWorkerCount({ totalRamGb: 64, freeRamGb: 50, logicalCores: 6, currentCount: 6 }),
    ).toMatchObject({ count: Math.floor(4 / AGENT_CPU_CORES), limitedBy: "cpu" });
    expect(
      recommendWorkerCount({ totalRamGb: 8, freeRamGb: 2, logicalCores: 4, currentCount: 2 }),
    ).toMatchObject({ count: 2, limitedBy: "min" });
  });
});
