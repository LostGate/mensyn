// nazik ağır iş sırası: makine genelinde aynı anda en çok `slot` ağır iş (varsayılan 1).
// Her `nazik calistir` (ve `calisma teslim` kontrolü) sıra klasörüne bir giriş yazar (<ms>-<pid>.json).
// Başlayan giriş `basladi` damgası alır; boş slot olunca bekleyenlerden önce `oncelik`i yüksek olan
// (teslim kontrolü), eşitse ilk gelen başlar. Karar sıra kilidinin (.kilit) altında verilir: iki
// bekleyen aynı boş slotu aynı anda alamaz. Sahibi ölen giriş (PID yok ya da PID başka sürece geçmiş:
// başlangıç zamanı farklı) atlanır ve silinir; öldürülen nazik (KILL_ON_JOB_CLOSE) slotu bırakır.
// İç içe nazik (slot sahibinin alt süreci: THROTTLE_SLOT) sıraya girmez, kilitlenme olmaz.
// Eski sürüm girişi (v yok, damga yok): eski kural, dosya sırasında ilk `slot` içindeyse çalışıyor sayılır.
// Öne alma (2026-10-30): test/teslim kontrolü (tam test, typecheck) sıraya girince slotu tutan iş
// askıya alınabilir render'sa (Blender, cad calistir, ffmpeg: girişte `askiya`) render'ın kendi
// nazik'i ağacını dondurur, girişine `duraklatildi` yazar; test bunu görünce başlar, test girişi
// kalkınca render kaldığı yerden sürer. Askıya alınamayan iş (Remotion, eski sürüm, `askiyaHata`)
// öne alınmaz: test eskisi gibi bekler.
// Kullanıcının işi (2026-11-02, `nazik calistir --kullanici`: `sahip: "kullanici"`, öncelik 2): teslim
// kontrolünün de önüne geçer ve test gibi askıya alınabilen render'ı duraklatır; build bitene dek bekler.
// Odak modu (focus.mjs): açıkken askıya alınabilen her render duraklar, kullanıcının işi dışında yeni iş
// başlamaz (çalışan build/test biter); süre dolunca render'lar sürer, sıra kaldığı yerden devam eder.
// Slotu bırakan iş (2026-11-02, idle.mjs): CPU'suz ve çıktısız kalan çalışan iş girişine `birakti`
// yazar; çalışmayı sürdürür ama slot saymaz, sırada da beklemez (siraDurumu dışında, birakilanlar).
// GPU havuzu (2026-11-04): Blender/Cycles render'ı ve GPU testi (girişte `havuz: "gpu"`) CPU işleriyle
// (tsc, vitest, build, yük testi) aynı slotu paylaşmaz; ayrı slotta (`gpuSlot`, varsayılan 1) koşar.
// Her havuz kendi sırasıdır: iki GPU işi birbirini bekler, CPU testi yalnız CPU havuzundaki render'ı
// öne alır. Odak modu ve kullanıcının işi iki havuzda da geçerlidir (kullanıcının CPU işi GPU render'ını da
// duraklatır). Havuzu yazılmamış (eski) giriş CPU sayılır.
// Son an (2026-11-04, `sonAn`: ör. yayın günü 12:00): son ana 6 saatten az kalan render'ı öncelikli
// test iş başına toplam en çok ~5 dk duraklatabilir (`testDurakMs`); sonra test render'ı beklemeden
// sırasını bekler. Kullanıcının işi ve odak modu bu sınıra bağlı değildir.
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { isFocusOn } from "./focus.mjs";
import { writeAtomic, sleepSync } from "./write-json.mjs";
import { salutation, dataPath } from "./root.mjs";
import { dynamicSlots } from "./dynamic-slot.mjs";

export const QUEUE_DIR = () =>
  (process.env.THROTTLE_QUEUE ?? process.env.NAZIK_SIRA) || dataPath("nazik-sira");

/** Tek girişi okur (yoksa ya da yarımsa null). */
export const readEntry = (f) => read(f);

const read = (f) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};

/** Sıradaki girişler (dosya sırası: eskiden yeniye). */
export function entries(dir = QUEUE_DIR()) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => /^\d+-\d+\.json$/.test(n))
    .sort((a, b) => Number(a.split("-")[0]) - Number(b.split("-")[0]) || a.localeCompare(b))
    .map((n) => ({ dosya: join(dir, n), ...read(join(dir, n)) }))
    .filter((g) => Number.isInteger(g.pid));
}

/**
 * Yaşayan girişler (sırayla); ölüler silinir.
 * @param {(g: { pid: number, baslangic?: number }) => Promise<boolean>} isAlive
 */
export async function liveQueue(isAlive, dir = QUEUE_DIR()) {
  const out = [];
  for (const g of entries(dir)) {
    if (await isAlive(g)) out.push(g);
    else rmSync(g.dosya, { force: true });
  }
  return out;
}

/** canliSira'nın eşzamanlı hâli (calisma teslim: yalnız PID varlığına bakar). */
export function liveQueueSync(isAlive, dir = QUEUE_DIR()) {
  const out = [];
  for (const g of entries(dir)) {
    if (isAlive(g)) out.push(g);
    else rmSync(g.dosya, { force: true });
  }
  return out;
}

/** Öne alan iş: test/teslim kontrolü. Türü yazılmamış eski girişte öncelik ya da `calisma teslim`. */
export const isTest = (g) =>
  g.tur === "test" ||
  (!g.tur &&
    ((g.oncelik ?? 0) > 0 || /\b(?:calisma\s+teslim|work\s+land)\b/i.test(String(g.cmd ?? ""))));

/** Kullanıcının elle başlattığı iş (en üst öncelik; odak modunda da başlar). */
export const isUser = (g) => g.sahip === "kullanici";

/** Öne alan iş: test/teslim kontrolü ya da kullanıcının işi. */
export const isPreempting = (g) => isUser(g) || isTest(g);

/** Öne alınabilir (askıya alınabilir) render: sahibi destekliyor, askıya alma başarısız olmadı, kullanıcının değil. */
export const canSuspend = (g) =>
  g.tur === "render" && g.askiya === true && !g.askiyaHata && !isUser(g);

/** Havuzu tek başına kullanan iş (`nazik calistir --yalniz`, günlük tam test). */
export const isAlone = (g) => g.yalniz === true;

/** Girişin kaynak havuzu: "gpu" (Blender/Cycles render, GPU testi) ya da "cpu" (geri kalan her şey). */
export const poolOf = (g) => (g?.havuz === "gpu" ? "gpu" : "cpu");

const POOLS = /** @type {const} */ (["cpu", "gpu"]);

/**
 * Havuz başına slot sayısı. `slot` sayıysa CPU slotudur (GPU 1); `{ cpu, gpu, test }` da olur.
 * `test`: aynı anda en çok kaç test işi (tam test, typecheck, teslim kontrolü) koşar (varsayılan 1).
 * @param {number | { cpu?: number, gpu?: number, test?: number }} [slot]
 */
export function slots(slot = 1) {
  const n = (v) => (Number.isInteger(v) && v >= 1 ? v : 1);
  return typeof slot === "object" && slot
    ? { cpu: n(slot.cpu), gpu: n(slot.gpu), test: n(slot.test) }
    : { cpu: n(slot), gpu: 1, test: 1 };
}

/** Son ana bu kadar az kalan render'ın test duraklatması sınırlanır. */
export const DEADLINE_NEAR_MS = 6 * 3600_000;
/** Son anı yakın render'ı testlerin duraklatabileceği toplam süre (iş başına). */
export const TEST_PAUSE_LIMIT_MS = 5 * 60_000;

/** Testlerin bu girişi şimdiye dek duraklattığı toplam süre (süren test duraklatması dahil). */
export function testPauseTotalMs(g, now = Date.now()) {
  const ongoing =
    g.duraklatildi && g.durakTuru === "test" ? Math.max(0, now - Date.parse(g.duraklatildi)) : 0;
  return (g.testDurakMs ?? 0) + (Number.isFinite(ongoing) ? ongoing : 0);
}

/** Son an koruması: son ana 6 saatten az kaldı ve test duraklatma payı (~5 dk) doldu. */
export function deadlineProtection(g, now = Date.now()) {
  const last = Date.parse(g.sonAn ?? "");
  if (!Number.isFinite(last) || last - now >= DEADLINE_NEAR_MS) return false;
  return testPauseTotalMs(g, now) >= TEST_PAUSE_LIMIT_MS;
}

const isRunning = (queue, slot) => {
  const oldWorker = new Set(queue.slice(0, slot).filter((g) => !g.v));
  return (g) => (g.v ? Boolean(g.basladi) && !g.birakti : oldWorker.has(g));
};

/** Slotu bırakmış ama süren işler (sırada değil, slot da saymaz). */
export const releasedEntries = (queue) => queue.filter((g) => g.v && g.basladi && g.birakti);

/**
 * Askıya alınması gereken çalışan render girişleri (saf; dosya yolları). Her havuzda ayrı: her yaşayan
 * öne alan giriş (test ya da kullanıcının işi; bekleyen ya da öne alıp çalışan) kendi havuzunda bir slot
 * ister (kullanıcının işi her havuzda); boş slot yetmezse o havuzda en son başlayan askıya uygun render'lar duraklatılır. Askıya
 * alınamayan iş ve son an korumasındaki render (havuzda kullanıcının işi yoksa) sayılır ama dokunulmaz.
 * Odak açıkken askıya uygun her çalışan render duraklar.
 * @param {any[]} queue  canlı girişler, dosya sırasında
 * @param {number | { cpu?: number, gpu?: number }} [slot]
 * @param {boolean} [focus]
 * @param {number} [now]
 * @returns {Set<string>}
 */
export function toPause(queue, slot = 1, focus = false, now = Date.now()) {
  const s = slots(slot);
  const out = new Set();
  for (const h of POOLS) for (const d of pausePool(queue, h, s[h], focus, now)) out.add(d);
  return out;
}

/** duraklatilacaklar'ın tek havuzdaki hâli: `h` havuzunun girişleri ve öteki havuzlardaki kullanıcı işi. */
function pausePool(all, h, slot, focus, now) {
  const queue = all.filter((g) => poolOf(g) === h);
  const runs = isRunning(queue, slot);
  if (focus) return queue.filter((g) => runs(g) && canSuspend(g)).map((g) => g.dosya);
  const tests = all.filter((g) => !g.birakti && (poolOf(g) === h ? isPreempting(g) : isUser(g)));
  if (!tests.length) return [];
  const hasUser = tests.some(isUser);
  const worker = queue.filter((g) => runs(g) && !isPreempting(g));
  const r = worker
    .filter((g) => canSuspend(g) && (hasUser || !deadlineProtection(g, now)))
    .sort((a, b) => String(b.basladi).localeCompare(String(a.basladi)));
  const n = worker.length - r.length;
  const k = Math.min(r.length, tests.length, Math.max(0, tests.length + n + r.length - slot));
  return r.slice(0, k).map((g) => g.dosya);
}

/**
 * Sıra durumu (saf): her girişe `calisiyor` ve bekleyenlere `yer` (1 tabanlı, kendi havuzundaki sıra
 * numarası). Çalışanlar önce, sonra bekleyenler (öncelik büyükten küçüğe, eşitse dosya sırası); CPU
 * havuzu GPU havuzundan önce.
 * @param {any[]} queue  canlı girişler, dosya sırasında
 * @param {number | { cpu?: number, gpu?: number }} [slot]
 */
export function queueStatus(queue, slot = 1) {
  const s = slots(slot);
  const p = POOLS.map((h) =>
    poolQueueStatus(
      queue.filter((g) => poolOf(g) === h),
      s[h],
    ),
  );
  return [
    ...p.flatMap((x) => x.filter((g) => g.calisiyor)),
    ...p.flatMap((x) => x.filter((g) => !g.calisiyor)),
  ];
}

/** siraDurumu'nun tek havuzdaki hâli. */
function poolQueueStatus(queue, slot) {
  queue = queue.filter((g) => !(g.v && g.basladi && g.birakti));
  const worker = queue.filter(isRunning(queue, slot));
  const pending = queue
    .filter((g) => !worker.includes(g))
    .map((g, i) => ({ g, i }))
    .sort((a, b) => (b.g.oncelik ?? 0) - (a.g.oncelik ?? 0) || a.i - b.i)
    .map((x) => x.g);
  return [
    ...worker.map((g) => ({ ...g, calisiyor: true })),
    ...pending.map((g, i) => ({ ...g, calisiyor: false, yer: worker.length + i + 1 })),
  ];
}

/**
 * Bu giriş şimdi başlayabilir mi (saf): zaten başlamışsa ya da çalışan + öndeki bekleyen < slot.
 * Öne alan giriş (test, kullanıcının işi) ayrıca öne alır: duraklatılmış render'lar ve öndeki öne
 * almayan bekleyenler sayılmaz; render duraklatılacak ama henüz onaylamadıysa `onalma` (çağıran sık
 * yoklar). Odak açıkken kullanıcının işi dışında hiçbir giriş başlamaz (`odak: true`). Karar yalnız
 * girişin kendi havuzunda verilir: GPU işi CPU işlerini, CPU işi GPU işlerini beklemez.
 * @param {number | { cpu?: number, gpu?: number }} [slot]
 * @returns {{ basla: true, preempted?: any[] } | { basla: false, yer: number, runningJobs: any[], preempt?: any[], singleTest?: true, testSlot?: number, odak?: true }}
 */
export function slotDecision(queue, file, slot = 1, focus = false, now = Date.now()) {
  const selfPid = queue.find((g) => g.dosya === file);
  if (!selfPid) throw new Error("nazik sıra girişi kayboldu");
  const h = poolOf(selfPid);
  const all = queue;
  queue = queue.filter((g) => poolOf(g) === h);
  const s = slots(slot);
  slot = s[h];
  const d = poolQueueStatus(queue, slot);
  const self = d.find((g) => g.dosya === file);
  if (self.calisiyor) return { basla: true };
  const runningJobs = d.filter((g) => g.calisiyor);
  const rejection = { basla: false, yer: self.yer, runningJobs };
  if (focus && !isUser(self)) return { ...rejection, odak: true };
  // Tek başına iş (`--yalniz`, günlük tam test): havuzu kendine alır. Çalışırken havuzda başka iş
  // başlamaz, beklerken arkasındakiler onu geçmez; kendisi havuz boşalınca ve önünde bekleyen yokken
  // başlar. Kullanıcının işi bunlara takılmaz. (2026-12-06: ikinci slottaki render/tsc/yük testiyle
  // tam takım 15 dk yerine 71 dk sürdü, 68 test zaman aşımına düştü.)
  if (!isUser(self)) {
    const aloneAhead = d.some((g) => isAlone(g) && (g.calisiyor || g.yer < self.yer));
    if (aloneAhead) return { ...rejection, yalniz: true };
    if (isAlone(self)) {
      const busy =
        runningJobs.some((g) => !g.duraklatildi) || d.some((g) => !g.calisiyor && g.yer < self.yer);
      return busy ? { ...rejection, yalniz: true } : { basla: true };
    }
  }
  // Test işleri (tam test, typecheck, teslim kontrolü) slot kaç olursa olsun aynı anda en çok
  // `testSlot` (veri\nazik.json, varsayılan 1) koşar: zamanlama testleri yük altında düşer.
  const countsAsTest = (g) => isTest(g) && !isUser(g);
  const testFull = runningJobs.filter((g) => countsAsTest(g) && !g.duraklatildi).length >= s.test;
  if (testFull && countsAsTest(self)) return { ...rejection, singleTest: true, testSlot: s.test };
  // Bu yüzden bekleyen testler, arkalarındaki test olmayan işin (render, derleme) yerini tutmaz.
  const notHeld = testFull
    ? d.filter((g) => !g.calisiyor && g.yer < self.yer && countsAsTest(g)).length
    : 0;
  if (self.yer - notHeld <= slot) return { basla: true };
  if (!isPreempting(self)) return rejection;
  const willPause = new Set(pausePool(all, h, slot, focus, now));
  const active = runningJobs.filter((g) => !(g.duraklatildi && willPause.has(g.dosya)));
  const testsAhead = d.filter((g) => !g.calisiyor && isPreempting(g) && g.yer < self.yer).length;
  const preempted = runningJobs.filter((g) => g.duraklatildi && willPause.has(g.dosya));
  if (active.length + testsAhead < slot) return { basla: true, preempted };
  // duraklatılacak render onay verince yer açılacak: sık yokla
  const pending = runningJobs.filter((g) => !g.duraklatildi && willPause.has(g.dosya));
  return pending.length ? { ...rejection, preempt: pending } : rejection;
}

/** Sıraya girer; giriş dosyasının yolunu döner. `oncelik` > 0: bekleyenlerin önüne geçer. */
export function enqueue(entry, dir = QUEUE_DIR()) {
  mkdirSync(dir, { recursive: true });
  const f = join(dir, `${Date.now()}-${entry.pid}.json`);
  writeAtomic(f, { v: 2, ...entry, sirayaGiris: new Date().toISOString() });
  return f;
}

/** Kendi girişini günceller (undefined alan silinir). Giriş yoksa (iş bitti) dokunmaz. */
export function updateEntry(file, patch) {
  const g = read(file);
  if (!g) return false;
  const fresh = { ...g, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete fresh[k];
  writeAtomic(file, fresh);
  return true;
}

/** Sıra kilidi altında da çağrılır: atomikYaz en çok ~1 sn bekler, KILIT_ESKI_MS'in çok altında. */
function stamp(file) {
  const g = read(file);
  if (g) writeAtomic(file, { ...g, basladi: new Date().toISOString() });
}

// Karar birkaç yüz ms sürer (yük altında PowerShell yardımcısı yavaşlar); bundan eskisi çökmüş sahip.
export const LOCK_STALE_MS = 30_000;
const lockPath = (dir) => join(dir, ".kilit");

/** Sıra kilidini bir kez dener (wx). Sahibi çökmüş eski kilit silinir. */
function tryLock(dir) {
  mkdirSync(dir, { recursive: true });
  const k = lockPath(dir);
  try {
    closeSync(openSync(k, "wx"));
    return true;
  } catch {
    try {
      if (Date.now() - statSync(k).mtimeMs > LOCK_STALE_MS) rmSync(k, { force: true });
    } catch {
      // başkası sildi
    }
    return false;
  }
}

const releaseLock = (dir) => rmSync(lockPath(dir), { force: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Kilit altında karar: başlayabiliyorsak damgalar. */
async function decide(file, { isAlive, dir, slot, odak: focus }) {
  while (!tryLock(dir)) await sleep(30 + Math.random() * 40);
  try {
    const k = slotDecision(await liveQueue(isAlive, dir), file, slot, focus());
    if (k.basla) stamp(file);
    return k;
  } finally {
    releaseLock(dir);
  }
}

function decideSync(file, { isAlive, dir, slot, odak: focus }) {
  while (!tryLock(dir)) sleepSync(30 + Math.random() * 40);
  try {
    const k = slotDecision(liveQueueSync(isAlive, dir), file, slot, focus());
    if (k.basla) stamp(file);
    return k;
  } finally {
    releaseLock(dir);
  }
}

const jobName = (g) => `${short(g.cmd)} (PID ${g.pid})`;
/** Test sınırı yüzünden bekleyen işin açıklaması (sınır: veri\nazik.json testSlot). */
const testLimitText = (k) =>
  ` — test işleri aynı anda ${k.testSlot > 1 ? `en çok ${k.testSlot}` : "tek"} koşar (zamanlama testleri yük altında düşer; sınır: nazik.json testSlot)`;
const waitMessage = (k) =>
  k.odak
    ? `bekliyor — odak modu açık (${salutation()} test ediyor); kapanınca sıraya göre başlar${k.runningJobs.length ? ` — çalışan: ${k.runningJobs.map(jobName).join(", ")}` : ""}`
    : `sırada (${k.yer}. sırada) — çalışan: ${k.runningJobs.map(jobName).join(", ") || "yok"}${k.singleTest ? testLimitText(k) : ""}${k.yalniz ? " — tek başına iş (günlük tam test) havuzu kendine alıyor" : ""}${k.preempt ? ` — öne alınıyor: ${k.preempt.map(jobName).join(", ")} duraklatılıyor` : ""}`;
const preemptedMessage = (k) =>
  `öne alındı — duraklatılan: ${k.preempted.map(jobName).join(", ")}; başlıyor`;
/** Render duraklatmayı onaylayana kadar test bu sıklıkla yoklar (render sahibi ~1 sn'de bir bakar). */
const PREEMPT_INTERVAL_MS = 250;

/**
 * Slot sayısı sabit (sayı, `{ cpu, gpu }`) ya da her yoklamada çağrılan işlev olabilir. İşlevle bekleyen
 * iş, beklerken değişen ayarı (veri\nazik.json `slot`/`gpuSlot`/`testSlot`) hemen kullanır; eskiden ayar süreç
 * başında bir kez okunuyor, sınır yükselse de sıradakiler eski sınırla bekliyordu (2026-12-02).
 * İşlev hata verirse (yarım yazılmış dosya) son okunan değer kalır.
 */
function slotReader(slot) {
  if (typeof slot !== "function") return () => slot;
  let last = 1;
  return () => {
    try {
      last = slot() ?? last;
    } catch {
      // son değer kalır
    }
    return last;
  };
}

/** Ayar dosyasındaki havuz slotları; her çağrıda dosyadan okunur (slotuBekle'ye işlev olarak verilir). */
export function configSlots(
  path = (process.env.THROTTLE_CONFIG ?? process.env.NAZIK_AYAR) || dataPath("nazik.json"),
) {
  const a = read(path);
  if (a === null && existsSync(path)) throw new Error(`nazik ayarı okunamadı: ${path}`);
  return currentSlots(a);
}

/**
 * Ayardan havuz slotları. `otoSlot: true` ise CPU/test slotu dinamik (dynamic-slot.mjs: aktif çalışan
 * sayısı, çekirdek, boş RAM, sıcaklık); yoksa sabit `slot`/`testSlot`. GPU her zaman `gpuSlot`.
 * `write: false`: dinamik durumu ilerletmeden okur (öne alma döngüsü gibi sık yoklayanlar).
 * @param {any} cfg
 * @param {{ dir?: string, write?: boolean, now?: number }} [o]
 * @returns {{ cpu: number, gpu: number, test: number, oto?: { aktif: number, hedef: number, neden: string } }}
 */
export function currentSlots(cfg, { dir = QUEUE_DIR(), write = true, now = Date.now() } = {}) {
  const n = (v) => {
    const x = Math.floor(Number(v));
    return Number.isFinite(x) && x >= 1 ? x : 1;
  };
  const gpu = n(cfg?.gpuSlot);
  if (cfg?.otoSlot === true)
    return dynamicSlots({ dir, cfg, queue: entries(dir), gpu, write, now });
  return { cpu: n(cfg?.slot), gpu, test: n(cfg?.testSlot) };
}

/** Bekleme mesajının anahtarı: yer ya da odak durumu değişince yeniden yazılır. */
const messageKey = (k) => (k.odak ? "odak" : k.yer);

/**
 * Slot boşalana kadar bekler. Sıradaki yer (ya da odak durumu) değiştikçe `say` ile yazar.
 * @param {string} file  kendi girişimiz
 * @param {{ isAlive: (g: any) => Promise<boolean>, say: (m: string) => void, intervalMs?: number, dir?: string, slot?: number | { cpu?: number, gpu?: number } | (() => number | { cpu?: number, gpu?: number }), odak?: () => boolean }} o
 */
export async function waitForSlot(
  file,
  { isAlive, say, intervalMs = 2000, dir = QUEUE_DIR(), slot = 1, odak: focus = () => isFocusOn() },
) {
  let last = 0;
  const currentSlot = slotReader(slot);
  for (;;) {
    const k = await decide(file, { isAlive, dir, slot: currentSlot(), odak: focus });
    if (k.basla) {
      if (k.preempted?.length) say(preemptedMessage(k));
      else if (last) say("sıra geldi, başlıyor");
      return;
    }
    if (messageKey(k) !== last) {
      say(waitMessage(k));
      last = messageKey(k);
    }
    await sleep(k.preempt ? Math.min(intervalMs, PREEMPT_INTERVAL_MS) : intervalMs);
  }
}

/**
 * slotuBekle'nin eşzamanlı hâli (spawnSync ile çalışan calisma teslim için). `enGecMs` dolarsa slot
 * beklenmeden başlar (giriş damgalanır, sonrakiler yine bekler) ve false döner; sıra geldiyse true.
 * Odak açıkken süre işlemez: odak kapandığı andan itibaren `enGecMs` yeniden sayılır.
 */
export function waitForSlotSync(
  file,
  {
    isAlive,
    say,
    intervalMs = 2000,
    dir = QUEUE_DIR(),
    slot = 1,
    maxWaitMs = Infinity,
    odak: focus = () => isFocusOn(),
  },
) {
  let last = 0;
  let end = Date.now() + maxWaitMs;
  const currentSlot = slotReader(slot);
  for (;;) {
    const k = decideSync(file, { isAlive, dir, slot: currentSlot(), odak: focus });
    if (k.basla) {
      if (k.preempted?.length) say(preemptedMessage(k));
      else if (last) say("sıra geldi, başlıyor");
      return true;
    }
    if (k.odak) end = Date.now() + maxWaitMs;
    else if (Date.now() >= end) {
      stamp(file);
      return false;
    }
    if (messageKey(k) !== last) {
      say(waitMessage(k));
      last = messageKey(k);
    }
    sleepSync(k.preempt ? Math.min(intervalMs, PREEMPT_INTERVAL_MS) : intervalMs);
  }
}

export const dequeue = (file) => rmSync(file, { force: true });

/** Ayar dosyasındaki CPU slot sayısı (panel; dinamikse kayıtlı durumdan, ilerletmeden okunur). */
export function configSlot(
  path = (process.env.THROTTLE_CONFIG ?? process.env.NAZIK_AYAR) || dataPath("nazik.json"),
) {
  return currentSlots(read(path), { write: false }).cpu;
}

const WORK_PATH = /[\\/]\.calisma[\\/]([^\\/]+)[\\/]([^\\/]+)/i;

/** Çalışma klasöründen proje adı: `.calisma\<rol>\<depo>`, `projeler\<ad>`, `Workspace\sistem`; yoksa undefined. */
export function projectName(cwd) {
  const s = String(cwd ?? "");
  const c = WORK_PATH.exec(s);
  if (c) return c[2];
  const p = /[\\/]projeler[\\/]([^\\/]+)/i.exec(s);
  if (p) return p[1];
  if (/[\\/]workspace[\\/]sistem(?:[\\/]|$)/i.test(s)) return "sistem";
  return undefined;
}

/** İşi başlatan rol: WORKSPACE_ROLE (ekip terminali), yoksa çalışma klasöründeki rol. */
export function roleName(env, cwd) {
  if (env) return String(env);
  return WORK_PATH.exec(String(cwd ?? ""))?.[1];
}

/**
 * Komut satırının okunur kısa adı: kabuk sarmalayıcısı (sh -c, cmd /c) ve ilk `&&`/`;`/`|`
 * sonrası atılır, `--` sonrası argümanlar düşer, yollar dosya adına iner, en çok 6 sözcük.
 * Ör. `sh -c npx electron-vite build && cd ../web` → `npx electron-vite build`;
 * `cad calistir C:/…/motor.py -- …` → `cad calistir motor.py`.
 */
export function readableLabel(cmd) {
  const first = (s) => s.split(/\s+(?:&&|\|\||;|\|)\s+/)[0].trim();
  let s = first(
    String(cmd ?? "")
      .replace(/\s+/g, " ")
      .trim(),
  );
  const wrap =
    /^(?:sh|bash|cmd(?:\.exe)?|powershell(?:\.exe)?)\s+(?:-c|\/c|-command)\s+(.*)$/i.exec(s);
  if (wrap) s = first(wrap[1].replace(/^["']|["']$/g, ""));
  const words = [];
  for (const t of s.split(" ")) {
    if (t === "--") break;
    const clean = t.replace(/^["']|["']$/g, "");
    words.push(/[\\/]/.test(clean) ? clean.split(/[\\/]/).filter(Boolean).pop() || clean : clean);
    if (words.length >= 6) break;
  }
  const out = words.join(" ");
  return out.length > 60 ? `${out.slice(0, 57)}…` : out;
}

/** Komut satırını kısaltır (sıra listesi ve mesaj için). */
export function short(cmd) {
  const s = String(cmd ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > 80 ? `${s.slice(0, 77)}…` : s;
}
