// Dinamik ağır iş slotu (2026-12-06): ayarda `otoSlot: true` ise CPU ve test slotu sabit sayı değil,
// aktif çalışan sayısıyla orantılı hesaplanır. Aktif çalışan: farkındalık görünümünde (awareness.json)
// "calisiyor" olan üyeler ile sırada işi olan (çalışan ya da bekleyen) roller; ikisinin birleşimi.
// Hedef = ceil(aktif × slotOran); üst sınır çekirdek (çekirdek / cekirdekBasinaIs) ve boş RAM
// (çalışan iş + (boş − rezerv) / isBasinaGB); alt sınır 1. GPU slotu ayardan gelir (varsayılan 1).
// Ani zıplama yok: slot en çok +1 adımla, hedef artisSn boyunca yüksek kaldıysa büyür; talep düşünce
// talepAzalisSn sonra −1. Baskıda (CPU sıcak: girişte `sicak`, boş RAM rezervin altında, CPU yükü
// cpuAzaltEsik üstünde sürekli) azalisSn'de bir −1; CPU yükü cpuEsik üstündeyken artış durur.
// Slot yalnız yeni işin başlamasını belirler: çalışan iş kesilmez (sıra `basladi` damgasına bakar).
// Durum sıra klasöründe `slot.json` (girişlerin adı <ms>-<pid>.json, karışmaz); bekleyen her nazik
// yoklamada aynı durumu okuyup ilerletir: aynı önceki durumdan aynı sonuç çıkar, adım süresi damgalı.
import { cpus, freemem, availableParallelism } from "node:os";
import { join } from "node:path";
import { readFileSync, statSync } from "node:fs";
import { writeAtomic } from "./write-json.mjs";
import { dataPath } from "./root.mjs";

export const DYNAMIC_DEFAULTS = {
  // aktif çalışan başına slot (6 aktif → 4)
  slotOran: 0.6,
  // iş başına çekirdek: 16 çekirdekte en çok 4 CPU işi
  cekirdekBasinaIs: 4,
  // yeni iş için gereken boş RAM ve sisteme bırakılan pay (GB)
  isBasinaGB: 1.5,
  ramRezervGB: 3,
  // CPU yükü (%): üstünde artış durur / sürekli üstünde azalır
  cpuEsik: 90,
  cpuAzaltEsik: 98,
  // test slotu = ceil(CPU slotu × testOran), CPU slotunu aşmaz
  testOran: 0.75,
  // elle üst sınır (null: yok)
  slotEnCok: null,
  artisSn: 30,
  azalisSn: 10,
  cpuAzalisSn: 60,
  talepAzalisSn: 60,
};

/** Farkındalık/durum bu kadar eskiyse geçersiz sayılır. */
const AWARENESS_STALE_MS = 5 * 60_000;
const STATE_STALE_MS = 5 * 60_000;
const BUSY = new Set(["calisiyor", "working", "busy"]);

const num = (v, d) => {
  const x = Number(v);
  return v !== null && v !== undefined && v !== "" && Number.isFinite(x) ? x : d;
};

/** Ayardaki dinamik slot ayarları (geçersiz değer varsayılana döner). */
export function dynamicConfig(cfg = {}) {
  const d = DYNAMIC_DEFAULTS;
  const pos = (v, x) => (num(v, x) > 0 ? num(v, x) : x);
  return {
    slotOran: pos(cfg.slotOran, d.slotOran),
    cekirdekBasinaIs: pos(cfg.cekirdekBasinaIs, d.cekirdekBasinaIs),
    isBasinaGB: pos(cfg.isBasinaGB, d.isBasinaGB),
    ramRezervGB: Math.max(0, num(cfg.ramRezervGB, d.ramRezervGB)),
    cpuEsik: pos(cfg.cpuEsik, d.cpuEsik),
    cpuAzaltEsik: pos(cfg.cpuAzaltEsik, d.cpuAzaltEsik),
    testOran: pos(cfg.testOran, d.testOran),
    slotEnCok: num(cfg.slotEnCok, 0) >= 1 ? Math.floor(num(cfg.slotEnCok, 0)) : null,
    artisSn: Math.max(0, num(cfg.artisSn, d.artisSn)),
    azalisSn: Math.max(0, num(cfg.azalisSn, d.azalisSn)),
    cpuAzalisSn: Math.max(0, num(cfg.cpuAzalisSn, d.cpuAzalisSn)),
    talepAzalisSn: Math.max(0, num(cfg.talepAzalisSn, d.talepAzalisSn)),
  };
}

const gb = (x) => `${x.toFixed(1).replace(".", ",")} GB`;

/**
 * Hedef slot (saf). `m`: { active, cores, freeGB, running, cpuLoad (0–100 | null), hot (°C metni | null) }.
 * @returns {{ target: number, talep: number, sinir: string | null, baski: { tur: "sicak"|"ram"|"cpu", neden: string } | null, artisDurur: string | null }}
 */
export function targetSlots(m, cfg = {}) {
  const c = dynamicConfig(cfg);
  const talep = Math.max(1, Math.ceil(Math.max(0, m.active) * c.slotOran));
  const coreCap = Math.max(1, Math.floor(m.cores / c.cekirdekBasinaIs));
  const ramCap = Math.max(1, m.running + Math.floor((m.freeGB - c.ramRezervGB) / c.isBasinaGB));
  const caps = [
    { n: coreCap, neden: `${m.cores} çekirdek` },
    { n: ramCap, neden: `boş RAM ${gb(m.freeGB)}` },
    ...(c.slotEnCok ? [{ n: c.slotEnCok, neden: "ayar slotEnCok" }] : []),
  ];
  const cap = caps.reduce((a, b) => (b.n < a.n ? b : a));
  const target = Math.max(1, Math.min(talep, cap.n));
  const load = typeof m.cpuLoad === "number" && Number.isFinite(m.cpuLoad) ? m.cpuLoad : null;
  const baski = m.hot
    ? { tur: /** @type {const} */ ("sicak"), neden: `CPU sıcak (${m.hot})` }
    : m.freeGB < c.ramRezervGB
      ? { tur: /** @type {const} */ ("ram"), neden: `boş RAM az (${gb(m.freeGB)})` }
      : load !== null && load >= c.cpuAzaltEsik
        ? { tur: /** @type {const} */ ("cpu"), neden: `CPU yükü %${Math.round(load)}` }
        : null;
  const artisDurur = baski
    ? baski.neden
    : load !== null && load >= c.cpuEsik
      ? `CPU yükü %${Math.round(load)}`
      : null;
  return { target, talep, sinir: cap.n < talep ? cap.neden : null, baski, artisDurur };
}

/** Test slotu: CPU slotuyla aynı mantık, oranla küçültülmüş (en az 1, CPU slotunu aşmaz). */
export const testSlotFor = (cpu, cfg = {}) =>
  Math.max(1, Math.min(cpu, Math.ceil(cpu * dynamicConfig(cfg).testOran)));

/**
 * Bir adım (saf): önceki durum + hedef → yeni durum. Artış +1, artisSn boyunca hedef yüksekse; azalış
 * baskıda azalisSn'de bir (CPU yükü baskısı cpuAzalisSn sürmeli ve slotu 2'nin altına indirmez),
 * talep düşünce talepAzalisSn sonra. Durum yoksa ya da eskiyse ayardaki sabit `slot`tan (≤ hedef) başlar.
 * @param {any} prev  önceki slot.json (ya da null)
 * @param {ReturnType<typeof targetSlots>} t
 * @param {number} now
 * @param {any} cfg  ayar (slot: başlangıç değeri)
 */
export function stepSlots(prev, t, now, cfg = {}) {
  const c = dynamicConfig(cfg);
  const fresh =
    prev && Number.isFinite(prev.cpu) && prev.cpu >= 1 && now - (prev.at ?? 0) <= STATE_STALE_MS;
  if (!fresh) {
    const start = Math.max(1, Math.floor(num(cfg.slot, 1)));
    const cpu = Math.max(1, Math.min(start, t.target) - (t.baski ? 1 : 0));
    return {
      cpu,
      changedAt: now,
      upSince: null,
      downSince: null,
      pressSince: t.baski ? now : null,
    };
  }
  const s = {
    cpu: prev.cpu,
    changedAt: prev.changedAt ?? 0,
    upSince: prev.upSince ?? null,
    downSince: prev.downSince ?? null,
    pressSince: prev.pressSince ?? null,
  };
  const since = (k) => (s[k] ??= now);
  if (t.baski) {
    s.upSince = s.downSince = null;
    const pressedFor = now - since("pressSince");
    const cpuOnly = t.baski.tur === "cpu";
    const floor = cpuOnly ? 2 : 1;
    if (
      s.cpu > floor &&
      pressedFor >= (cpuOnly ? c.cpuAzalisSn : 0) * 1000 &&
      now - s.changedAt >= c.azalisSn * 1000
    ) {
      s.cpu -= 1;
      s.changedAt = now;
    }
    return s;
  }
  s.pressSince = null;
  if (s.cpu > t.target) {
    s.upSince = null;
    if (now - since("downSince") >= c.talepAzalisSn * 1000) {
      s.cpu -= 1;
      s.changedAt = now;
      s.downSince = now;
    }
  } else if (s.cpu < t.target && !t.artisDurur) {
    s.downSince = null;
    if (now - since("upSince") >= c.artisSn * 1000 && now - s.changedAt >= c.artisSn * 1000) {
      s.cpu += 1;
      s.changedAt = now;
      s.upSince = now;
    }
  } else {
    s.upSince = s.downSince = null;
  }
  return s;
}

/** Kısa açıklama: "6 aktif çalışan", "6 aktif çalışan · sınır: 16 çekirdek", "… · baskı: CPU sıcak (98 °C) (slot azalır)". */
export function reasonText(state, t, active) {
  const base = `${active} aktif çalışan`;
  if (t.baski)
    return `${base} · baskı: ${t.baski.neden} (${t.baski.tur === "cpu" ? "artış durdu, sürerse azalır" : "slot azalır"})`;
  if (state.cpu < t.target)
    return `${base} · ${t.artisDurur ? `artış bekliyor: ${t.artisDurur}` : `artıyor → ${t.target}`}`;
  if (state.cpu > t.target) return `${base} · azalıyor → ${t.target}`;
  return t.sinir ? `${base} · sınır: ${t.sinir}` : base;
}

const readJson = (f) => {
  try {
    const text = readFileSync(f, "utf8");
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text); // BOM'u at
  } catch {
    return null;
  }
};

/** Farkındalık görünümünde şimdi çalışan üyeler (dosya yoksa/eskiyse boş). */
export function busyMembers(path = dataPath("ekip", "farkindalik.json"), now = Date.now()) {
  const a = readJson(path);
  if (!a) return [];
  let updated = Date.parse(a.updated ?? a.guncellendi ?? "");
  if (!Number.isFinite(updated)) {
    try {
      updated = statSync(path).mtimeMs;
    } catch {
      return [];
    }
  }
  if (now - updated > AWARENESS_STALE_MS) return [];
  const members = a.members ?? a.uyeler ?? [];
  return members
    .filter((u) => BUSY.has(u?.status ?? u?.durum))
    .filter((u) => {
      const t = Date.parse(u.lastActivity ?? u.sonEtkinlik ?? "");
      return !Number.isFinite(t) || now - t <= AWARENESS_STALE_MS;
    })
    .map((u) => String(u.id));
}

/** CPU zaman toplamları (tüm çekirdekler): yük = 1 − Δboşta/Δtoplam. */
export function cpuTimes(list = cpus()) {
  let idle = 0;
  let total = 0;
  for (const c of list) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total };
}

/** İki örnek arasındaki CPU yükü (%); örnek yoksa ya da aynıysa null. */
export function loadBetween(a, b) {
  if (!a || !b) return null;
  const dt = b.total - a.total;
  if (!(dt > 0)) return null;
  return Math.min(100, Math.max(0, (1 - (b.idle - a.idle) / dt) * 100));
}

/**
 * Sıra girişlerinden ve makineden ölçüler. `queue`: sıra girişleri (canlı ya da ham).
 * @param {{ queue: any[], awarenessPath?: string, now?: number, prev?: any, cores?: number, freeBytes?: number, times?: { idle: number, total: number } }} o
 */
export function measure({
  queue,
  awarenessPath,
  now = Date.now(),
  prev = null,
  cores,
  freeBytes,
  times,
}) {
  const cpuQueue = queue.filter((g) => g?.havuz !== "gpu");
  const keys = new Set(busyMembers(awarenessPath, now));
  for (const g of queue)
    if (!(g.basladi && g.birakti)) keys.add(g.rol ? String(g.rol) : `pid:${g.pid}`);
  const running = cpuQueue.filter((g) => g.basladi && !g.birakti).length;
  const hot = queue.find((g) => g?.sicak)?.sicak ?? null;
  const sample = { ...(times ?? cpuTimes()), at: now };
  const p = prev?.cpuSample;
  const age = p ? now - p.at : Infinity;
  // 1 sn'den yakın örnek gürültülü: önceki yük kalır, örnek yenilenmez
  const keepSample = age < 1000;
  const cpuLoad = keepSample
    ? (prev?.cpuLoad ?? null)
    : age <= 60_000
      ? loadBetween(p, sample)
      : null;
  return {
    active: keys.size,
    cores: cores ?? (availableParallelism ? availableParallelism() : cpus().length),
    freeGB: (freeBytes ?? freemem()) / 2 ** 30,
    running,
    cpuLoad,
    hot,
    cpuSample: keepSample ? p : sample,
  };
}

export const stateFile = (dir) => join(dir, "slot.json");

/**
 * Dinamik slotları hesaplar, durumu bir adım ilerletip slot.json'a yazar.
 * `write: false` (ör. öne alma döngüsü, salt okuma): kayıtlı durumu kullanır, yoksa hesaplar ama yazmaz.
 * @param {{ dir: string, cfg: any, queue: any[], now?: number, write?: boolean, gpu?: number, awarenessPath?: string, cores?: number, freeBytes?: number, times?: { idle: number, total: number } }} o
 * @returns {{ cpu: number, gpu: number, test: number, oto: { aktif: number, hedef: number, neden: string } }}
 */
export function dynamicSlots({
  dir,
  cfg,
  queue,
  now = Date.now(),
  write = true,
  gpu = 1,
  ...metrics
}) {
  const file = stateFile(dir);
  const prev = readJson(file);
  if (!write && prev && Number.isFinite(prev.cpu) && now - (prev.at ?? 0) <= STATE_STALE_MS) {
    return { cpu: prev.cpu, gpu, test: prev.test ?? testSlotFor(prev.cpu, cfg), oto: prev.oto };
  }
  const m = measure({ queue, now, prev, ...metrics });
  const t = targetSlots(m, cfg);
  const s = stepSlots(prev, t, now, cfg);
  const test = testSlotFor(s.cpu, cfg);
  const oto = { aktif: m.active, hedef: t.target, neden: reasonText(s, t, m.active) };
  if (write) {
    try {
      writeAtomic(file, { ...s, test, at: now, oto, cpuLoad: m.cpuLoad, cpuSample: m.cpuSample });
    } catch {
      // yazılamazsa bu yoklamanın değeri yine kullanılır
    }
  }
  return { cpu: s.cpu, gpu, test, oto };
}

/**
 * `nazik isler`/`durum` slot satırı: "ağır iş slotu: CPU 2/4 · GPU 0/1 · test en çok 3 · otomatik: 6 aktif çalışan".
 * @param {{ cpu: number, slot: number, gpu: number, gpuSlot: number, testSlot?: number, oto?: { neden: string } }} d
 */
export function slotLine(d) {
  const test = d.testSlot ? ` · test en çok ${d.testSlot}` : "";
  const why = d.oto ? ` · otomatik: ${d.oto.neden}` : " · sabit (ayar)";
  return `ağır iş slotu: CPU ${d.cpu}/${d.slot} · GPU ${d.gpu}/${d.gpuSlot}${test}${why}`;
}
