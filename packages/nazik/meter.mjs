// Başlık çubuğu sistem göstergesi (2026-12-03): sunucu makinesinin CPU/GPU kullanımı ve sıcaklığı,
// 2 sn'de bir. Yalnız dinleyici varken örnekler; son dinleyici gidince typeperf ve nvidia-smi hemen
// kapanır.
// - CPU % ve °C: Windows'un typeperf aracı, tek uzun ömürlü süreç (örnek başına ~2 ms CPU; PowerShell
//   yardımcısıyla ~35 ms). Sayaçlar Görev Yöneticisi'nin "% Processor Utility"si ve nazik'in ACPI yolunun
//   okuduğu "Thermal Zone Information" (aynı formül ve süzgeç: K/10 − 273,15, 0–130 °C, en yükseği).
// - Kaynak seçimi nazik'le aynı: açılışta bir kez throttle.ps1 `temperature` sorulur; LibreHardwareMonitor
//   okuyorsa ya da typeperf açılamazsa (yetki, yerelleştirilmiş sayaç adı) her örnek PowerShell
//   yardımcısından (throttle.ps1 `measure`) alınır. Eşikler nazik.json'dan: sakin değer uyarı, eşik tehlike.
// - GPU % ve °C: tek uzun ömürlü `nvidia-smi -lms` süreci.
// - nazik slotu: çalışan iş ve sıcaklık yüzünden duraklama (panel.mjs).
// Okunamayan değer null'dır; tahmin yazılmaz.
import { spawn } from "node:child_process";
import { hostname } from "node:os";
import { createInterface } from "node:readline";
import { createHelper, loadConfig } from "./throttle.mjs";
import { panelData } from "./panel.mjs";

export const INTERVAL_MS = 2000;
/** Son 60 sn (30 örnek). */
export const HISTORY_MS = 60_000;
/** Son dinleyiciden sonra PowerShell yardımcısının açık kalacağı süre. */
export const HELPER_WAIT_MS = 60_000;

/**
 * İki ham örnekten CPU yüzdesi (Görev Yöneticisi gibi 0–100'e kırpılır); hesaplanamazsa null.
 * @param {{ u?: number | null, b?: number | null } | null | undefined} prev
 * @param {{ u?: number | null, b?: number | null } | null | undefined} now
 */
export function cpuPercent(prev, now) {
  if (!prev || !now) return null;
  const { u: u0, b: b0 } = prev;
  const { u: u1, b: b1 } = now;
  if (![u0, b0, u1, b1].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  const db = /** @type {number} */ (b1) - /** @type {number} */ (b0);
  const du = /** @type {number} */ (u1) - /** @type {number} */ (u0);
  if (db <= 0 || du < 0) return null;
  return Math.round(Math.min(100, Math.max(0, du / db)));
}

/**
 * Yardımcının yanıtından CPU yüzdesi: sayaç doğrudan verdiyse (y) o, yoksa ham sayaç farkı (u, b).
 * @param {{ y?: number | null, u?: number | null, b?: number | null } | null | undefined} prev
 * @param {{ y?: number | null, u?: number | null, b?: number | null } | null | undefined} now
 */
export function cpuValue(prev, now) {
  if (typeof now?.y === "number" && Number.isFinite(now.y))
    return Math.round(Math.min(100, Math.max(0, now.y)));
  return cpuPercent(prev, now);
}

const number = (s) => {
  const v = Number.parseFloat(String(s ?? "").trim());
  return Number.isFinite(v) ? v : null;
};

/**
 * `nvidia-smi --query-gpu=name,utilization.gpu,temperature.gpu --format=csv,noheader,nounits` satırı.
 * "[N/A]" gibi okunamayan alan null olur.
 * @param {string} line
 */
export function gpuLine(line) {
  const p = line.split(",").map((s) => s.trim());
  if (p.length < 3 || !p[0]) return null;
  const percent = number(p[1]);
  const c = number(p[2]);
  return {
    ad: p[0],
    yuzde: percent === null ? null : Math.round(Math.min(100, Math.max(0, percent))),
    c: c === null ? null : Math.round(c),
  };
}

/**
 * Uzun ömürlü nvidia-smi akışı (ilk GPU). Yoksa ya da kapanırsa son değer null kalır.
 * @param {(v: { ad: string, yuzde: number | null, c: number | null } | null) => void} onData
 * @param {number} intervalMs
 */
export function nvidiaStream(onData, intervalMs = INTERVAL_MS) {
  let ps;
  try {
    ps = spawn(
      "nvidia-smi",
      [
        "--query-gpu=name,utilization.gpu,temperature.gpu",
        "--format=csv,noheader,nounits",
        "-i",
        "0",
        "-lms",
        String(intervalMs),
      ],
      { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
  } catch {
    onData(null);
    return () => {};
  }
  ps.on("error", () => onData(null));
  ps.on("exit", () => onData(null));
  createInterface({ input: ps.stdout }).on("line", (l) => onData(gpuLine(l)));
  return () => {
    try {
      ps.kill();
    } catch {
      // zaten kapalı
    }
  };
}

export const TYPEPERF_COUNTERS = [
  "\\Processor Information(_Total)\\% Processor Utility",
  "\\Thermal Zone Information(*)\\High Precision Temperature",
];

/** typeperf CSV satırını alanlara ayırır ("a","b" → [a, b]). */
function csvFields(line) {
  return [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1] ?? "");
}

/**
 * typeperf çıktısını okuyan durum makinesi: başlık satırı sütunları belirler, veri satırı { yuzde, c }.
 * Sıcaklık nazik'in ACPI yoluyla aynı: K/10 − 273,15, 0–130 °C dışı atılır, en yükseği 0,1'e yuvarlanır.
 */
export function typeperfReader() {
  let cpuColumn = -1;
  /** @type {number[]} */
  let heatColumns = [];
  return {
    /** @param {string} line */
    line(line) {
      if (!line.startsWith('"')) return null;
      const a = csvFields(line);
      if (a[0]?.startsWith("(PDH-CSV")) {
        cpuColumn = a.findIndex((x) => x.endsWith("% Processor Utility"));
        heatColumns = a.flatMap((x, i) => (x.endsWith("High Precision Temperature") ? [i] : []));
        return null;
      }
      if (cpuColumn < 0 && !heatColumns.length) return null;
      const y = number(a[cpuColumn]);
      const v = heatColumns
        .map((i) => number(a[i]))
        .filter((x) => x !== null)
        .map((k) => /** @type {number} */ (k) / 10 - 273.15)
        .filter((c) => c > 0 && c < 130);
      return {
        yuzde: y === null ? null : Math.round(Math.min(100, Math.max(0, y))),
        c: v.length ? Math.round(Math.max(...v) * 10) / 10 : null,
      };
    },
  };
}

/**
 * Uzun ömürlü typeperf süreci. Veri vermeden kapanırsa (geçersiz sayaç, yetki) onVeri(null).
 * @param {(v: { yuzde: number | null, c: number | null } | null) => void} onData
 * @param {number} intervalMs
 */
export function typeperfStream(onData, intervalMs = INTERVAL_MS) {
  let ps;
  try {
    ps = spawn(
      "typeperf",
      [...TYPEPERF_COUNTERS, "-si", String(Math.max(1, Math.round(intervalMs / 1000)))],
      { stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
  } catch {
    onData(null);
    return () => {};
  }
  const reader = typeperfReader();
  let done = false;
  const last = () => {
    if (done) return;
    done = true;
    onData(null);
  };
  ps.on("error", last);
  ps.on("exit", last);
  createInterface({ input: ps.stdout }).on("line", (l) => {
    const v = reader.line(l);
    if (v && !done) onData(v);
  });
  return () => {
    done = true;
    try {
      ps.kill();
    } catch {
      // zaten kapalı
    }
  };
}

/** Yuvarlanmış °C; geçersizse null. */
const degree = (c) => (typeof c === "number" && Number.isFinite(c) ? Math.round(c) : null);

/**
 * Göstergenin nazik bölümü: slot, çalışan işler (sıcaklık yüzünden duraklama nedeniyle), sıra uzunluğu.
 * @param {ReturnType<typeof panelData>} v
 */
export function throttleSummary(v) {
  return {
    slot: v.slot,
    calisan: v.calisan.map((g) => ({
      pid: g.pid,
      etiket: g.etiket,
      ...(g.rol ? { rol: g.rol } : {}),
      ...(g.sahip ? { sahip: g.sahip } : {}),
      ...(g.proje ? { proje: g.proje } : {}),
      ...(g.tur ? { tur: g.tur } : {}),
      durum: g.durum,
      ...(g.sicak ? { sicak: g.sicak } : {}),
      ...(g.duraklatan ? { duraklatan: g.duraklatan } : {}),
      ...(g.sureMs !== undefined ? { sureMs: g.sureMs } : {}),
    })),
    sirada: v.sirada.length,
  };
}

/**
 * Paylaşılan örnekleyici: her bağlantı abone olur; ilk abonede başlar, son abone gidince durur.
 * @param {{
 *   intervalMs?: number, helperWaitMs?: number,
 *   helperFn?: () => { olcum: () => Promise<any>, sicaklik?: () => Promise<any>, close: () => void },
 *   cpuFn?: typeof typeperfStream | null,
 *   gpuFn?: typeof nvidiaStream,
 *   panelFn?: () => ReturnType<typeof panelData>,
 *   cfgFn?: () => any,
 *   makine?: string,
 *   now?: () => number,
 * }} [o]
 */
export function createMeter(o = {}) {
  const intervalMs = o.intervalMs ?? INTERVAL_MS;
  const waitMs = o.helperWaitMs ?? HELPER_WAIT_MS;
  const helperFn = o.helperFn ?? createHelper;
  // null: typeperf hiç denenmez (yalnız PowerShell yardımcısı)
  let cpuFn = o.cpuFn === undefined ? typeperfStream : o.cpuFn;
  const gpuFn = o.gpuFn ?? nvidiaStream;
  const panelFn = o.panelFn ?? (() => panelData());
  const cfgFn = o.cfgFn ?? loadConfig;
  const machine = o.makine ?? hostname();
  const now = o.now ?? Date.now;
  const stale = (t, x) => !x || t - x.t > intervalMs * 2.5;

  /** @type {Set<(o: any) => void>} */
  const subscribers = new Set();
  /** @type {any[]} */
  let history = [];
  let helper = null;
  let closeHelper;
  let stopGpu = null;
  /** @type {{ ad: string, yuzde: number | null, c: number | null, t: number } | null} */
  let gpu = null;
  let gpuName = null;
  /** "tp": typeperf akışı, "ps": PowerShell yardımcısı (LHM ya da typeperf açılamadı). */
  let mode = cpuFn ? "tp" : "ps";
  /** Açılışta bir kez: nazik'in sıcaklık kaynağı LibreHardwareMonitor mı (undefined: henüz sorulmadı). */
  let lhm;
  let stopCpu = null;
  let previous = null;
  let timer;
  let firstTimer;
  let stillRunning = false;
  let running = false;
  let session = 0;

  const getHelper = () => {
    clearTimeout(closeHelper);
    if (!helper) helper = helperFn();
    return helper;
  };
  const releaseHelper = () => {
    clearTimeout(closeHelper);
    closeHelper = setTimeout(() => {
      helper?.close();
      helper = null;
    }, waitMs);
    closeHelper.unref?.();
  };

  const readThreshold = () => {
    try {
      const cfg = cfgFn();
      const t = Number(cfg.sicaklikEsik);
      if (cfg.sicaklikEsik && Number.isFinite(t)) {
        const s = Number(cfg.sicaklikSakin);
        return {
          uyari: cfg.sicaklikSakin != null && Number.isFinite(s) ? Math.min(s, t) : t,
          tehlike: t,
        };
      }
    } catch {
      // ayar dosyası bozuk: renk eşiği yok
    }
    return { uyari: null, tehlike: null };
  };

  const publish = (cpu, cpuC, cpuSource) => {
    let throttle = null;
    try {
      throttle = throttleSummary(panelFn());
    } catch {
      // sıra dosyası anlık okunamadı
    }
    const t = now();
    // GPU değeri iki aralıktan eskiyse (nvidia-smi takıldı/kapandı) okunamadı sayılır.
    const g = stale(t, gpu) ? null : gpu;
    const example = {
      t,
      makine: machine,
      cpu,
      cpuC: degree(cpuC),
      cpuKaynak: cpuC == null ? null : cpuSource,
      gpu: g?.yuzde ?? null,
      gpuC: g?.c ?? null,
      gpuAd: gpuName,
      esik: readThreshold(),
      nazik: throttle,
    };
    history = [...history.filter((x) => t - x.t < HISTORY_MS), example];
    for (const f of subscribers) f(example);
  };

  // PowerShell yolu: her örnekte throttle.ps1 `measure`.
  const psTick = async () => {
    if (stillRunning || mode !== "ps") return; // önceki örnek bitmedi: üst üste binme
    stillRunning = true;
    try {
      let raw = null;
      try {
        raw = await getHelper().olcum();
      } catch {
        helper = null; // kapandıysa bir sonraki örnekte yeniden açılır
      }
      if (!running || mode !== "ps") return;
      // Oturumun ilk örneği yalnız taban (yüzde iki örnek arasından): ikincisi 1 sn sonra.
      if (previous === null && raw) {
        previous = raw;
        firstTimer = setTimeout(() => void psTick(), Math.min(1000, intervalMs));
        return;
      }
      const cpu = cpuValue(previous, raw);
      previous = raw;
      publish(cpu, raw?.c, raw?.kaynak ?? null);
    } finally {
      stillRunning = false;
    }
  };

  const switchToPs = () => {
    if (!running || mode === "ps") return;
    mode = "ps";
    stopCpu?.();
    stopCpu = null;
    previous = null;
    void psTick();
    timer = setInterval(() => void psTick(), intervalMs);
  };

  // typeperf yolu: her satır bir örnek (saat typeperf'te).
  const startTp = () => {
    const current = session;
    let dataArrived = false;
    stopCpu = /** @type {typeof typeperfStream} */ (cpuFn)((v) => {
      if (current !== session || !running || mode !== "tp") return;
      if (v === null) {
        // veri vermeden kapandıysa bu makinede typeperf yok sayılır
        if (!dataArrived) cpuFn = null;
        switchToPs();
        return;
      }
      dataArrived = true;
      publish(v.yuzde, v.c, "acpi");
    }, intervalMs);
  };

  const begin = () => {
    running = true;
    session++;
    previous = null;
    stopGpu = gpuFn((v) => {
      if (v) gpuName = v.ad;
      gpu = v ? { ...v, t: now() } : null;
    }, intervalMs);
    mode = cpuFn && lhm !== true ? "tp" : "ps";
    if (mode === "tp") {
      startTp();
      // nazik'in kaynak sırası: LibreHardwareMonitor okuyorsa sıcaklık ondan (PowerShell yolu)
      if (lhm === undefined) {
        const current = session;
        const h = getHelper();
        Promise.resolve(h.sicaklik ? h.sicaklik() : null)
          .then((s) => {
            lhm = s?.kaynak === "lhm";
            if (lhm && current === session) switchToPs();
          })
          .catch(() => {})
          .finally(() => {
            if (mode === "tp") releaseHelper();
          });
      }
    } else {
      void psTick();
      timer = setInterval(() => void psTick(), intervalMs);
    }
  };

  const stop = () => {
    running = false;
    clearInterval(timer);
    clearTimeout(firstTimer);
    stopCpu?.();
    stopCpu = null;
    stopGpu?.();
    stopGpu = null;
    gpu = null;
    releaseHelper();
  };

  return {
    /**
     * Abone ol: her örnekte fn çağrılır; dönen fonksiyon aboneliği bırakır.
     * @param {(o: any) => void} fn
     */
    subscribe(fn) {
      subscribers.add(fn);
      if (!running) begin();
      return () => {
        if (!subscribers.delete(fn)) return;
        if (subscribers.size === 0) stop();
      };
    },
    /** Son 60 sn'nin örnekleri (yeni bağlanan istemcinin mini grafiği için). */
    history: () => history.filter((x) => now() - x.t < HISTORY_MS),
    /** Örnekleme sürüyor mu (test ve ölçüm için). */
    calisiyor: () => running,
    /** Şu anki CPU kaynağı (test ve ölçüm için). */
    kaynak: () => mode,
    /** Her şeyi hemen kapat (test temizliği). */
    close() {
      subscribers.clear();
      stop();
      clearTimeout(closeHelper);
      helper?.close();
      helper = null;
    },
  };
}
