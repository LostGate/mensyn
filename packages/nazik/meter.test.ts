import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cpuValue,
  cpuPercent,
  gpuLine,
  throttleSummary,
  createMeter,
  typeperfReader,
  type SistemOrnegi,
} from "./meter.mjs";

describe("cpuYuzdesi", () => {
  it("ham sayaç farkından (Δu/Δb) Görev Yöneticisi yüzdesi", () => {
    expect(cpuPercent({ u: 1000, b: 100 }, { u: 1000 + 18.7 * 50, b: 150 })).toBe(19);
    expect(cpuPercent({ u: 0, b: 0 }, { u: 50_000, b: 100 })).toBe(100);
  });
  it("hesaplanamayan durum null: ilk örnek, eksik sayaç, sayaç sıfırlanması", () => {
    expect(cpuPercent(null, { u: 1, b: 1 })).toBeNull();
    expect(cpuPercent({ u: null, b: null }, { u: 1, b: 1 })).toBeNull();
    expect(cpuPercent({ u: 10, b: 10 }, { u: 20, b: 10 })).toBeNull();
    expect(cpuPercent({ u: 10, b: 10 }, { u: 5, b: 20 })).toBeNull();
  });
});

describe("cpuDegeri", () => {
  it("sayaç yüzdeyi doğrudan verdiyse onu, vermediyse ham farkı kullanır", () => {
    expect(cpuValue(null, { y: 18.6 })).toBe(19);
    expect(cpuValue({ y: 3 }, { y: 104 })).toBe(100);
    expect(cpuValue({ u: 0, b: 0 }, { y: null, u: 2000, b: 100 })).toBe(20);
    expect(cpuValue({ y: null }, { y: null })).toBeNull();
  });
});

describe("gpuSatiri", () => {
  it("nvidia-smi csv satırı; ondalık sıcaklık yuvarlanır", () => {
    expect(gpuLine("NVIDIA GeForce RTX 4060 Laptop GPU, 7, 64.52")).toEqual({
      ad: "NVIDIA GeForce RTX 4060 Laptop GPU",
      yuzde: 7,
      c: 65,
    });
  });
  it("okunamayan alan null, bozuk satır null (tahmin yok)", () => {
    expect(gpuLine("GPU, [N/A], 51")).toEqual({ ad: "GPU", yuzde: null, c: 51 });
    expect(gpuLine("No devices were found")).toBeNull();
  });
});

describe("typeperfOkuyucu", () => {
  // typeperf'in gerçek başlık satırı (ters bölüler olduğu gibi)
  const TITLE = String.raw`"(PDH-CSV 4.0)","\\LAPTOP-1\Processor Information(_Total)\% Processor Utility","\\LAPTOP-1\Thermal Zone Information(\_TZ.THRM)\High Precision Temperature","\\LAPTOP-1\Thermal Zone Information(\_TZ.CPUZ)\High Precision Temperature"`;
  it("başlıktan sütunları bulur; nazik'in ACPI formülüyle en yüksek sıcaklık", () => {
    const o = typeperfReader();
    expect(o.line("")).toBeNull();
    expect(o.line(TITLE)).toBeNull();
    expect(o.line('"12/03/2026 05:49:02.094","12.967220","3482.000000","3512.000000"')).toEqual({
      yuzde: 13,
      c: 78.1,
    });
  });
  it("okunamayan alan null; aralık dışı sıcaklık atılır (tahmin yok)", () => {
    const o = typeperfReader();
    o.line(TITLE);
    expect(o.line('"t"," ","2731.000000","0"')).toEqual({ yuzde: null, c: null });
    expect(o.line("Exiting, please wait...")).toBeNull();
  });
});

describe("nazikOzeti", () => {
  it("çalışan işi sıcaklık duraklamasıyla taşır, sırayı sayar", () => {
    const o = throttleSummary({
      slot: 1,
      calisan: [
        { pid: 5, etiket: "npm run build", rol: "calisan2", durum: "duraklatildi", sicak: "99 °C" },
      ],
      sirada: [{ pid: 6, etiket: "x" }],
      birakilan: [],
      odak: { acik: false },
      now: 0,
    } as never);
    expect(o).toEqual({
      slot: 1,
      calisan: [
        { pid: 5, etiket: "npm run build", rol: "calisan2", durum: "duraklatildi", sicak: "99 °C" },
      ],
      sirada: 1,
    });
  });
});

describe("olcerOlustur (PowerShell yolu)", () => {
  afterEach(() => vi.useRealTimers());

  function setup() {
    vi.useFakeTimers();
    let u = 0;
    const helper = {
      olcum: vi.fn(async () => {
        u += 25 * 100; // her örnekte %25
        return { u, b: u / 25, c: 76.4, kaynak: "acpi" };
      }),
      close: vi.fn(),
    };
    const helperFn = vi.fn(() => helper);
    let writeGpu: (
      v: { ad: string; yuzde: number | null; c: number | null } | null,
    ) => void = () => {};
    const stopGpu = vi.fn();
    const gpuFn = vi.fn((f: typeof writeGpu) => {
      writeGpu = f;
      return stopGpu;
    });
    const meter = createMeter({
      helperFn,
      cpuFn: null,
      gpuFn,
      panelFn: () =>
        ({ slot: 1, calisan: [], sirada: [], birakilan: [], odak: {}, now: 0 }) as never,
      cfgFn: () => ({ sicaklikEsik: 98, sicaklikSakin: 92 }),
      makine: "laptop-1",
      now: () => Date.now(),
      helperWaitMs: 60_000,
    });
    return {
      meter,
      helper,
      helperFn,
      gpuFn,
      stopGpu,
      gpu: (v: Parameters<typeof writeGpu>[0]) => writeGpu(v),
    };
  }

  it("dinleyici yokken örneklemez; ilk abonede başlar, 2 sn'de bir gönderir", async () => {
    const k = setup();
    expect(k.helperFn).not.toHaveBeenCalled();
    expect(k.gpuFn).not.toHaveBeenCalled();
    const incoming: SistemOrnegi[] = [];
    const release = k.meter.subscribe((o) => incoming.push(o));
    k.gpu({ ad: "RTX", yuzde: 12, c: 64 });
    await vi.advanceTimersByTimeAsync(1000); // taban + 1 sn sonra ilk yüzde
    expect(incoming).toHaveLength(1);
    expect(incoming[0]).toMatchObject({
      makine: "laptop-1",
      cpu: 25,
      cpuC: 76,
      gpu: 12,
      gpuC: 64,
      gpuAd: "RTX",
      esik: { uyari: 92, tehlike: 98 },
      nazik: { slot: 1, calisan: [], sirada: 0 },
    });
    k.gpu({ ad: "RTX", yuzde: 13, c: 64 });
    await vi.advanceTimersByTimeAsync(4000);
    expect(incoming.length).toBe(3);
    release();
  });

  it("son dinleyici gidince örnekleme ve nvidia-smi durur, yardımcı bekleme sonunda kapanır", async () => {
    const k = setup();
    const a = k.meter.subscribe(() => {});
    const b = k.meter.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(3000);
    a();
    expect(k.meter.calisiyor()).toBe(true);
    b();
    expect(k.meter.calisiyor()).toBe(false);
    expect(k.stopGpu).toHaveBeenCalledTimes(1);
    const number = k.helper.olcum.mock.calls.length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(k.helper.olcum.mock.calls.length).toBe(number); // gizliyken örnek yok
    expect(k.helper.close).not.toHaveBeenCalled();
    // bekleme içinde yeniden açılırsa aynı yardımcı kullanılır (PowerShell yeniden açılmaz)
    const c = k.meter.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(2000);
    expect(k.helperFn).toHaveBeenCalledTimes(1);
    c();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(k.helper.close).toHaveBeenCalledTimes(1);
  });

  it("okunamayan değer null: sıcaklık yok, GPU akışı kesildi ya da bayat", async () => {
    const k = setup();
    k.helper.olcum.mockImplementation(
      async () => ({ u: null, b: null, c: null, kaynak: null }) as never,
    );
    const incoming: SistemOrnegi[] = [];
    const release = k.meter.subscribe((o) => incoming.push(o));
    k.gpu({ ad: "RTX", yuzde: 5, c: 60 });
    await vi.advanceTimersByTimeAsync(1000); // ilk örnek taban, ikincisi 1 sn sonra
    expect(incoming[0]).toMatchObject({ cpu: null, cpuC: null, gpu: 5 });
    await vi.advanceTimersByTimeAsync(6000); // GPU 6 sn'dir yeni satır vermedi
    expect(incoming.at(-1)).toMatchObject({ gpu: null, gpuC: null });
    k.gpu(null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(incoming.at(-1)).toMatchObject({ gpu: null, gpuC: null });
    release();
  });

  it("geçmiş son 60 sn'yi tutar", async () => {
    const k = setup();
    const release = k.meter.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(90_000);
    const g = k.meter.history();
    expect(g.length).toBeGreaterThanOrEqual(29);
    expect(g.length).toBeLessThanOrEqual(31);
    expect(Date.now() - g[0]!.t).toBeLessThan(60_000);
    release();
  });

  it("nazik koruması kapalıysa eşik yok", async () => {
    const k = setup();
    const meter = createMeter({
      helperFn: () => k.helper,
      cpuFn: null,
      gpuFn: () => () => {},
      panelFn: () =>
        ({ slot: 1, calisan: [], sirada: [], birakilan: [], odak: {}, now: 0 }) as never,
      cfgFn: () => ({ sicaklikEsik: null }),
      now: () => Date.now(),
    });
    const incoming: SistemOrnegi[] = [];
    const release = meter.subscribe((o) => incoming.push(o));
    await vi.advanceTimersByTimeAsync(1000);
    expect(incoming[0]?.esik).toEqual({ uyari: null, tehlike: null });
    release();
    meter.close();
  });
});

describe("olcerOlustur (typeperf yolu)", () => {
  afterEach(() => vi.useRealTimers());

  function setup(temperatureSource: string | null = "acpi") {
    vi.useFakeTimers();
    const helper = {
      olcum: vi.fn(async () => ({ y: 40, c: 88, kaynak: "lhm" })),
      sicaklik: vi.fn(async () => ({ c: 70, kaynak: temperatureSource })),
      close: vi.fn(),
    };
    let write: (v: { yuzde: number | null; c: number | null } | null) => void = () => {};
    const stopTp = vi.fn();
    const cpuFn = vi.fn((f: typeof write) => {
      write = f;
      return stopTp;
    });
    const meter = createMeter({
      helperFn: () => helper,
      cpuFn,
      gpuFn: () => () => {},
      panelFn: () =>
        ({ slot: 1, calisan: [], sirada: [], birakilan: [], odak: {}, now: 0 }) as never,
      cfgFn: () => ({ sicaklikEsik: 98, sicaklikSakin: 92 }),
      now: () => Date.now(),
      helperWaitMs: 60_000,
    });
    return { meter, helper, cpuFn, stopTp, write: (v: Parameters<typeof write>[0]) => write(v) };
  }

  it("her typeperf satırı bir örnek; PowerShell yalnız açılışta kaynak için sorulur, sonra kapanır", async () => {
    const k = setup();
    const incoming: SistemOrnegi[] = [];
    const release = k.meter.subscribe((o) => incoming.push(o));
    await vi.advanceTimersByTimeAsync(0);
    k.write({ yuzde: 19, c: 78.1 });
    k.write({ yuzde: 21, c: 79.4 });
    expect(incoming.map((o) => [o.cpu, o.cpuC, o.cpuKaynak])).toEqual([
      [19, 78, "acpi"],
      [21, 79, "acpi"],
    ]);
    expect(k.meter.kaynak()).toBe("tp");
    expect(k.helper.sicaklik).toHaveBeenCalledTimes(1);
    expect(k.helper.olcum).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(k.helper.close).toHaveBeenCalledTimes(1);
    release();
    expect(k.stopTp).toHaveBeenCalledTimes(1);
    // ikinci açılışta kaynak yeniden sorulmaz
    const b2 = k.meter.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(k.helper.sicaklik).toHaveBeenCalledTimes(1);
    b2();
  });

  it("nazik LibreHardwareMonitor okuyorsa PowerShell yoluna geçer (aynı kaynak)", async () => {
    const k = setup("lhm");
    const incoming: SistemOrnegi[] = [];
    const release = k.meter.subscribe((o) => incoming.push(o));
    await vi.advanceTimersByTimeAsync(0);
    expect(k.meter.kaynak()).toBe("ps");
    expect(k.stopTp).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(incoming.at(-1)).toMatchObject({ cpu: 40, cpuC: 88, cpuKaynak: "lhm" });
    release();
  });

  it("typeperf veri vermeden kapanırsa PowerShell yoluna düşer ve bir daha denemez", async () => {
    const k = setup();
    const incoming: SistemOrnegi[] = [];
    const release = k.meter.subscribe((o) => incoming.push(o));
    k.write(null);
    expect(k.meter.kaynak()).toBe("ps");
    await vi.advanceTimersByTimeAsync(1000);
    expect(incoming.at(-1)).toMatchObject({ cpu: 40 });
    release();
    const b2 = k.meter.subscribe(() => {});
    expect(k.cpuFn).toHaveBeenCalledTimes(1);
    expect(k.meter.kaynak()).toBe("ps");
    b2();
    k.meter.close();
  });
});
