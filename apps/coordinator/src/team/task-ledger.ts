// İş defteri (2026-11-16): her işin tek kaydı `<stateDir>/is-defteri.json`. Numara, çalışan, işi veren
// koordinatör (SendMessage adı), proje/konu, durum ve sonuç burada durur.
// - Koordinatör çalışana SendMessage atınca (is-degisimi.ts → `isVer`) iş açılır ya da aynı işin
//   devamıysa mevcut kayıt tazelenir; çalışanın açık eski işi "yarida" kapanır.
// - Çalışan `is ara | is soru | is teslim` (cli/is.ts) ile durumu yazar; teslim bloğu kayda girer ve
//   araç SendMessage için doğru adres + etiketi verir. Koordinatör `is onay <no>` ile kapatır;
//   teslim edilmeden biten ya da vazgeçilen işi Direktör'ün onayıyla `is kapat <no> "<neden>"` kapatır
//   (durum "kapatildi", kayıt silinmez; 2026-12-11).
// - Çalışan kancası (is-sahibi.ts) mesajdaki `[#<no>]` etiketiyle cevabı o işi veren koordinatöre çevirir.
// is-sahipleri.json (eski kayıt) aynen yazılmaya devam eder; okuyanlar bozulmaz.
// Yazanlar birden çok süreç (koordinatör, CLI): her değişiklik kilit dosyası altında oku-değiştir-yaz,
// yazım geçici dosya + fsync + rename (okuyan yarım dosya görmez; elektrik kesilse de içerik diskte).
// Önceki sağlam hâl `<defter>.bak`'ta durur: ana dosya bozuksa oradan okunur (yalnız son değişiklik
// kaybolur), bozuk dosya `<defter>.bozuk-<zaman>` olarak saklanır.
import {
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { stateFile } from "@workspace/shared/yerlesim";
import {
  ledgerFromJson,
  ledgerToStored,
  type TaskStep,
  stepAdvance,
  stepsFinish,
  stepsAdd,
  stepsSetup,
} from "@workspace/shared";

export const TASK_LEDGER_FILE = "is-defteri.json";
export const TASK_STATUSES = [
  "verildi",
  "calisiyor",
  "bekliyor",
  "teslim",
  "onay",
  "yarida",
  "kapatildi",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
/** Çalışanın elinde süren iş. */
export const OPEN_STATES: ReadonlySet<TaskStatus> = new Set(["verildi", "calisiyor", "bekliyor"]);
/** Kapanmış işlerden en çok bu kadarı tutulur (açıklar hep kalır). */
export const CLOSED_MAX = 300;
/** Kilit bu kadar eskiyse sahibi düşmüştür (süreç çöktü): kırılır. */
export const LOCK_STALE_MS = 10_000;
export const LOCK_WAIT_MS = 5_000;
/** Sonuç/ara durum metni üst sınırı (teslim bloğu birkaç satırdır). */
export const TEXT_MAX = 4_000;

export interface TaskRecord {
  no: number;
  /** Çalışan kimliği (calisan1…). */
  role: string;
  /** İşi veren koordinatörün oturum adı (deneme öneki dahil). */
  coordinator: string;
  project: string | null;
  topic: string | null;
  repo: string | null;
  status: TaskStatus;
  /** İlk verildiği an (ms). */
  givenAt: number;
  /** Son değişiklik (ms). */
  updatedAt: number;
  /** Teslim bloğu (teslim/onay) ya da kapanış nedeni (yarida, kapatildi). */
  result: string | null;
  /** Son ara durum ya da soru. */
  interimStatus: string | null;
  /** İş değişiminde devir notu yazıldı mı (null: devir istenmedi / bilinmiyor). */
  handoverNote: boolean | null;
  /** Son teslim anı (ms). Eski kayıtta yok. */
  deliveredAt?: number | null;
  /**
   * Teslim/onaydan sonra koordinatörden devam mesajı geldi (ms): iş kapalı kalır, çalışan ara durum
   * ya da yeni teslim yazınca yeniden açılır. Eski kayıtta yok.
   */
  followUpAt?: number | null;
  /**
   * İşin adımları (koordinatörün mesajındaki "Adımlar:" listesi). `is ara` sıradakini, `is teslim`
   * hepsini bitirir; sohbetteki iş kartı bunu çizer. Mesajda liste yoksa alan yok.
   */
  steps?: TaskStep[];
  /** Görev mesajından kuralla çıkan kısa başlık (kart başlığı yokken iş kartında görünür). */
  title?: string | null;
  /** Soru (bekliyor) koordinatörce cevaplandı (ms); yeni soruda sıfırlanır. Eski kayıtta yok. */
  questionAnsweredAt?: number | null;
  /**
   * Sahibi boşta ve ilerleme yokken kendiliğinden yarıda kapandığı an (ms, bayat-is.ts). Sahibi
   * sonra `is ara | is teslim` yazarsa (arada rolüne yeni iş verilmediyse) iş yeniden açılır.
   */
  staleClosedAt?: number | null;
  /** Koordinatörün `is kapat` ile kapattığı an (ms); neden `result`'ta. */
  closedAt?: number | null;
}

export interface Ledger {
  version: 1;
  lastNo: number;
  tasks: TaskRecord[];
}

export class LedgerError extends Error {}

export const ledgerPath = (stateDir: string): string => stateFile(stateDir, TASK_LEDGER_FILE);
const emptyLedger = (): Ledger => ({ version: 1, lastNo: 0, tasks: [] });

function parse(raw: string): Ledger {
  // Eski (Türkçe) ya da çift yazılmış defter da okunur (alan 12; ledger-keys.ts).
  const v = ledgerFromJson(JSON.parse(raw));
  if (!v || typeof v !== "object" || !Array.isArray(v.tasks) || typeof v.lastNo !== "number")
    throw new LedgerError("task ledger format is corrupt");
  return { version: 1, lastNo: v.lastNo, tasks: v.tasks as unknown as TaskRecord[] };
}

const backupPath = (path: string) => `${path}.bak`;

function parseFile(path: string): { ledger: Ledger; raw: string } {
  const raw = readFileSync(path, "utf8");
  try {
    return { ledger: parse(raw), raw };
  } catch (err) {
    if (err instanceof LedgerError) throw err;
    throw new LedgerError(`task ledger could not be read: ${(err as Error).message}`);
  }
}

/**
 * Ana dosya bozuksa (2026-12-08: elektrik kesintisinde 870 KB'lık defter sıfır baytla doldu) son sağlam
 * kopyaya döner; o da yoksa ya da bozuksa ilk hata atılır.
 */
function readState(path: string): { ledger: Ledger; raw: string | null; fromBackup: boolean } {
  if (!existsSync(path)) return { ledger: emptyLedger(), raw: null, fromBackup: false };
  try {
    return { ...parseFile(path), fromBackup: false };
  } catch (err) {
    const bak = backupPath(path);
    if (!existsSync(bak)) throw err;
    try {
      const { ledger } = parseFile(bak);
      process.emitWarning(`${(err as Error).message}; using ${bak}`);
      return { ledger, raw: null, fromBackup: true };
    } catch {
      throw err;
    }
  }
}

/**
 * Defteri okur. Dosya yoksa boş defter; bozuksa son sağlam kopya (`.bak`), o da yoksa `DefterHatasi`
 * (sessizce boş dönmek numaraları sıfırlar ve kayıtların üstüne yazar).
 */
export function readLedger(stateDir: string): Ledger {
  return readState(ledgerPath(stateDir)).ledger;
}

/** Yazıp diske indirir (fsync): rename'den önce içerik diskte olmalı, yoksa çökmede dosya sıfır kalır. */
function writeDurable(file: string, text: string): void {
  const fd = openSync(file, "w");
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Windows'ta yeni silinen dosya kısa süre "silinmeyi bekliyor" kalır (başka süreç tutamağı kapatana
 * dek); o arada açma/yeniden adlandırma EPERM/EACCES/EBUSY verir. Kilit meşgul sayılır, beklenir
 * (#142: eşzamanlı yazımda süreç düşüyordu).
 */
const temporary = (err: unknown) =>
  ["EPERM", "EACCES", "EBUSY"].includes((err as NodeJS.ErrnoException).code ?? "");

function getLock(lock: string, now: () => number): void {
  const begin = now();
  for (;;) {
    if (now() - begin > LOCK_WAIT_MS)
      throw new LedgerError("task ledger lock could not be acquired");
    try {
      closeSync(openSync(lock, "wx"));
      return;
    } catch (err) {
      if (temporary(err)) {
        sleep(20);
        continue;
      }
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    try {
      if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) {
        unlinkSync(lock);
        continue;
      }
    } catch {
      continue; // kilit bu arada kalktı
    }
    sleep(20);
  }
}

/** Kilit altında oku-değiştir-yaz; `fn`'in dönüşü döner. */
export function changeLedger<T>(stateDir: string, fn: (d: Ledger) => T): T {
  const path = ledgerPath(stateDir);
  const lock = `${path}.kilit`;
  getLock(lock, Date.now);
  try {
    const { ledger: d, raw, fromBackup } = readState(path);
    const result = fn(d);
    pruneClosed(d);
    const tmp = `${path}.${process.pid}.tmp`;
    writeDurable(tmp, JSON.stringify(ledgerToStored(d), null, 2));
    // Bozuk ana dosya incelemek için saklanır; sağlam önceki hâl yedeğe geçer.
    if (fromBackup) copyFileSync(path, `${path}.bozuk-${Date.now()}`);
    else if (raw !== null) writeDurable(backupPath(path), raw);
    // Kilit dışı okuyan (defterOku) ya da tarayıcı hedefi açık tutuyorsa rename kısa süre reddedilir.
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(tmp, path);
        break;
      } catch (err) {
        if (!temporary(err) || attempt >= 50) throw err;
        sleep(20);
      }
    }
    return result;
  } finally {
    try {
      unlinkSync(lock);
    } catch {
      // kilit zaten kırılmış
    }
  }
}

function pruneClosed(d: Ledger): void {
  const closed = d.tasks.filter((i) => !OPEN_STATES.has(i.status));
  if (closed.length <= CLOSED_MAX) return;
  const at = new Set(
    closed.sort((a, b) => a.updatedAt - b.updatedAt).slice(0, closed.length - CLOSED_MAX),
  );
  d.tasks = d.tasks.filter((i) => !at.has(i));
}

const trim = (m: string) => (m.length > TEXT_MAX ? `${m.slice(0, TEXT_MAX)}…` : m);

const newer = (a: TaskRecord, b: TaskRecord) =>
  a.updatedAt > b.updatedAt || (a.updatedAt === b.updatedAt && a.no > b.no);

/**
 * Rolün en son dokunulan kaydı (yarıda kalanlar dahil). Çalışan iki projede açık iş tutabildiği için
 * numara değil son güncelleme belirler: `[devam]` ile tazelenen eski iş güncel iştir.
 */
export function lastTask(d: Ledger, role: string): TaskRecord | null {
  let most: TaskRecord | null = null;
  for (const i of d.tasks) if (i.role === role && (!most || newer(i, most))) most = i;
  return most;
}

/** Rolün defterdeki açık işi (verildi/calisiyor/bekliyor; en yenisi); yoksa null. */
export function openTaskOf(d: Ledger, role: string): TaskRecord | null {
  let most: TaskRecord | null = null;
  for (const i of d.tasks)
    if (i.role === role && OPEN_STATES.has(i.status) && (!most || newer(i, most))) most = i;
  return most;
}

/** Açık işin başka koordinatörce el değiştirmeden korunduğu süre; daha eski açık iş engel olmaz. */
export const OWNER_PROTECTION_MS = 24 * 60 * 60_000;

/**
 * Başka koordinatörün süren işi (Ö2, 2026-11-30): çalışanın son işi açık, yakın zamanda dokunulmuş ve
 * başka bir koordinatörün ise o iş döner; yoksa null. `[devam]` (aynı işe ek) ve `[devral]` (işi açıkça
 * devralma) mesajları çağıran tarafından ayrılır.
 */
export function otherCoordinatorOfTask(
  d: Ledger,
  role: string,
  coordinator: string,
  now: number,
): TaskRecord | null {
  const last = lastTask(d, role);
  if (!last || !OPEN_STATES.has(last.status) || last.coordinator === coordinator) return null;
  return now - last.updatedAt < OWNER_PROTECTION_MS ? last : null;
}

/** Rolün bu projedeki en son dokunulan, yarıda kalmamış işi. */
function projectTask(d: Ledger, role: string, project: string): TaskRecord | null {
  let most: TaskRecord | null = null;
  for (const i of d.tasks)
    if (
      i.role === role &&
      i.project === project &&
      i.status !== "yarida" &&
      (!most || newer(i, most))
    )
      most = i;
  return most;
}

export interface AssignTaskInput {
  role: string;
  coordinator: string;
  project: string | null;
  topic: string | null;
  repo: string | null;
  /** Mesaj açıkça aynı işin devamı ([devam], düzelt notu, kart revizesi). */
  followUp: boolean;
  /**
   * `[devam]` mesajın başında açık etiket: oturum sıfırlanmaz (is-degisimi.ts). Bu projedeki iş
   * tazelenir; başka projedeki açık iş yarıda kapanmaz (çalışan iki projede iş tutabilir).
   */
  continueLabel?: boolean;
  /** Mesajdaki adım listesi (is-adimlari.ts adimlariAyikla); yoksa boş ya da tanımsız. */
  steps?: readonly string[];
  /** Yeni işin kısa başlığı (is-basligi.ts kuralBasligi). */
  title?: string | null;
  time: number;
}

/**
 * Bu mesaj rolün son işinin devamı mı? Açık `[devam]` (başka koordinatörden de: genel + proje aynı
 * işi izler) ya da aynı koordinatörden aynı konu → devam. Süren işte aynı koordinatörün konusuz
 * mesajı (soru cevabı, ek bilgi) da devamdır; teslim/onaydan sonra işaretsiz konusuz mesaj yeni iştir
 * (iş değişimi kararıyla aynı: o durumda oturum da sıfırlanır).
 */
export function isContinue(last: TaskRecord | null, g: AssignTaskInput): boolean {
  if (!last || last.status === "yarida") return false;
  if (g.followUp) return !g.project || !last.project || g.project === last.project;
  if (last.coordinator !== g.coordinator) return false;
  if (g.topic)
    return (
      g.topic === last.topic &&
      (g.repo ?? last.repo) === last.repo &&
      (!g.project || g.project === last.project)
    );
  if (!OPEN_STATES.has(last.status)) return false;
  return !g.project || g.project === last.project;
}

/** Koordinatörden çalışana mesaj: yeni iş açar ya da süren işi tazeler. Kaydı döner. */
export function assignTask(
  stateDir: string,
  g: AssignTaskInput,
): { task: TaskRecord; isNew: boolean; closing: number[] } {
  return changeLedger(stateDir, (d) => {
    // Açık [devam]: bu projenin işi (son kayıt başka projede olsa da). Yoksa yeni iş, ama oturum
    // sürdüğü için öbür projenin açık işi yarıda kapanmaz.
    const projectContinuation =
      g.continueLabel && g.project ? projectTask(d, g.role, g.project) : null;
    const last = projectContinuation ?? lastTask(d, g.role);
    if (last && (projectContinuation || isContinue(last, g))) {
      // Süren işe başka koordinatörün [devam]'ı (Genel'in "durumun ne?" eki gibi) sahibini değiştirmez:
      // teslim işi verene döner. Kapanmış işin devamı (revize) yeni sahibe geçer.
      if (!OPEN_STATES.has(last.status)) last.coordinator = g.coordinator;
      last.project = g.project ?? last.project;
      last.topic = g.topic ?? last.topic;
      last.repo = g.repo ?? last.repo;
      // Teslim/onaydan sonra gelen devam işi yeniden AÇMAZ (2026-11-30): "kart açtım", teşekkür ya da
      // kısa soru da [devam] taşır ve biten işi saatlerce "sürüyor" gösteriyordu. Revize gerçekse
      // çalışan `is ara` / `is teslim` yazar; iş o an açılır (durumYaz).
      if (!OPEN_STATES.has(last.status)) last.followUpAt = g.time;
      // Soru bekleyen işe gelen mesaj cevaptır: bayat iş süresi bundan sonra işler.
      if (last.status === "bekliyor") last.questionAnsweredAt = g.time;
      // Devam mesajındaki ek adımlar listenin sonuna girer (ek kapsam).
      if (g.steps?.length) last.steps = stepsAdd(last.steps ?? [], g.steps);
      last.updatedAt = g.time;
      return { task: { ...last }, isNew: false, closing: [] };
    }
    const no = d.lastNo + 1;
    d.lastNo = no;
    const closing: number[] = [];
    for (const i of d.tasks) {
      if (g.continueLabel || i.role !== g.role || !OPEN_STATES.has(i.status)) continue;
      closing.push(i.no);
      i.status = "yarida";
      i.result = `new task arrived (#${no})`;
      i.updatedAt = g.time;
    }
    const task: TaskRecord = {
      no,
      role: g.role,
      coordinator: g.coordinator,
      project: g.project,
      topic: g.topic,
      repo: g.repo,
      status: "verildi",
      givenAt: g.time,
      updatedAt: g.time,
      result: null,
      interimStatus: null,
      handoverNote: null,
      ...(g.steps?.length ? { steps: stepsSetup(g.steps) } : {}),
      ...(g.title ? { title: g.title } : {}),
    };
    d.tasks.push(task);
    return { task: { ...task }, isNew: true, closing };
  });
}

export type WorkerStatus = "calisiyor" | "bekliyor" | "teslim";

/**
 * Çalışanın durum yazımı. `no` verilmezse rolün son işi (yarıda kalan hariç). İş yoksa, başka role
 * aitse ya da yarıda kapanmışsa `DefterHatasi`.
 */
export function writeStatus(
  stateDir: string,
  g: {
    role: string;
    no?: number | undefined;
    status: WorkerStatus;
    text: string;
    time: number;
    /** Ara sonuçta biten adımın numarası (1'den); verilmezse sıradaki adıma geçilir. */
    step?: number | undefined;
  },
): TaskRecord {
  return changeLedger(stateDir, (d) => {
    const task = g.no != null ? d.tasks.find((i) => i.no === g.no) : lastTask(d, g.role);
    if (!task)
      throw new LedgerError(
        g.no != null ? `no task numbered #${g.no}` : `no recorded task for ${g.role}`,
      );
    if (task.role !== g.role)
      throw new LedgerError(`#${task.no} belongs to ${task.role}, not ${g.role}`);
    if (task.status === "yarida") {
      if (!againOpenable(d, task))
        throw new LedgerError(
          `#${task.no} was closed midway (${task.result ?? "new task"}); give the number of the current task`,
        );
      // Kendiliğinden kapanan işte sahibi yeniden çalışıyor: iş açılır, kapanış nedeni silinir.
      task.staleClosedAt = null;
      task.result = null;
    }
    // Onaylanan ya da koordinatörün kapattığı iş yalnız sonra devam mesajı geldiyse (revize) ara
    // durumla yeniden açılır.
    if (task.status === "onay" && g.status !== "teslim" && !task.followUpAt)
      throw new LedgerError(`#${task.no} was approved and closed`);
    if (task.status === "kapatildi" && g.status !== "teslim" && !task.followUpAt)
      throw new LedgerError(`#${task.no} was closed by the coordinator (${task.result ?? ""})`);
    const text = trim(g.text.trim());
    if (g.status === "teslim") {
      task.result = text;
      task.deliveredAt = g.time;
    } else task.interimStatus = text;
    if (task.steps?.length) {
      if (g.status === "teslim") task.steps = stepsFinish(task.steps);
      else if (g.status === "calisiyor") task.steps = stepAdvance(task.steps, g.step);
    }
    task.status = g.status;
    task.followUpAt = null;
    if (g.status === "bekliyor") task.questionAnsweredAt = null;
    task.updatedAt = g.time;
    return { ...task };
  });
}

/** Kendiliğinden (bayat) kapanan iş, kapandıktan sonra rolüne yeni iş verilmediyse yeniden açılır. */
function againOpenable(d: Ledger, task: TaskRecord): boolean {
  const closed = task.staleClosedAt;
  if (!closed) return false;
  return !d.tasks.some((i) => i.role === task.role && i.no !== task.no && i.givenAt >= closed);
}

/** Bayat iş kapanış nedeni (deftere `sonuc` olarak yazılır). */
export function staleReason(idleMs: number, lastProgress: number): string {
  const sa = Math.floor(idleMs / 3_600_000);
  const time = new Date(lastProgress).toLocaleString("en-GB", {
    dateStyle: "short",
    timeStyle: "short",
  });
  return `closed midway automatically: owner idle for ${sa} h, no progress (last progress ${time})`;
}

/**
 * Bayat işleri yarıda kapatır (bayat-is.ts `bayatIsler` adayları). Aday hesaplandıktan sonra kayıt
 * değiştiyse (ara durum, soru, teslim, yeni mesaj) ya da iş zaten kapandıysa dokunulmaz. Kapananlar döner.
 */
export function closeStaleTasks(
  stateDir: string,
  candidates: readonly { no: number; updatedAt: number; lastProgress: number; idleMs: number }[],
  time: number,
): TaskRecord[] {
  if (!candidates.length) return [];
  return changeLedger(stateDir, (d) => {
    const closing: TaskRecord[] = [];
    for (const a of candidates) {
      const task = d.tasks.find((i) => i.no === a.no);
      if (!task || !OPEN_STATES.has(task.status) || task.updatedAt !== a.updatedAt) continue;
      task.status = "yarida";
      task.result = staleReason(a.idleMs, a.lastProgress);
      task.staleClosedAt = time;
      task.updatedAt = time;
      closing.push({ ...task });
    }
    return closing;
  });
}

/** Koordinatör teslimi onayladı: iş kapanır. */
export function approve(stateDir: string, no: number, time: number): TaskRecord {
  return changeLedger(stateDir, (d) => {
    const task = d.tasks.find((i) => i.no === no);
    if (!task) throw new LedgerError(`no task numbered #${no}`);
    if (!submitDone(task))
      throw new LedgerError(`#${no} was not delivered (status: ${task.status})`);
    task.status = "onay";
    task.followUpAt = null;
    task.updatedAt = time;
    return { ...task };
  });
}

/**
 * Koordinatör işi teslimsiz kapatır (Direktör'ün onayıyla; teslim edilmeden bitmiş ya da vazgeçilmiş iş).
 * Kayıt silinmez: durum "kapatildi", neden `result`'a yazılır. Onaylı ya da zaten kapatılmış işte hata.
 */
export function closeTask(stateDir: string, no: number, reason: string, time: number): TaskRecord {
  const why = reason.trim();
  if (!why) throw new LedgerError("a reason is required");
  return changeLedger(stateDir, (d) => {
    const task = d.tasks.find((i) => i.no === no);
    if (!task) throw new LedgerError(`no task numbered #${no}`);
    if (task.status === "onay") throw new LedgerError(`#${no} was already approved and closed`);
    if (task.status === "kapatildi") throw new LedgerError(`#${no} is already closed`);
    task.result = trim(`closed by the coordinator: ${why}`);
    task.status = "kapatildi";
    task.closedAt = time;
    task.followUpAt = null;
    task.updatedAt = time;
    return { ...task };
  });
}

/**
 * Teslim edilmiş mi: durum teslim ya da eski defterde teslimden sonra `[devam]` ile "verildi"ye dönmüş
 * ama çalışanın o zamandan beri ara durum yazmadığı iş (sonuç duruyor).
 */
function submitDone(task: TaskRecord): boolean {
  return task.status === "teslim" || (task.status === "verildi" && Boolean(task.result?.trim()));
}

/**
 * Onay kartı onaylandı (birleşti, yayınlandı ya da görüldü): kartı açan rolün, kart açılmadan önce
 * verilmiş en son kapanmamış işi onaylanır. Kart açıldıktan sonra verilen iş (çalışan başka işe geçti)
 * dokunulmaz. Kapanan işin numarası, yoksa null.
 */
export function cardApproved(
  stateDir: string,
  g: { role: string; cardOpened: number; time: number; result?: string },
): number | null {
  return changeLedger(stateDir, (d) => {
    let most: TaskRecord | null = null;
    for (const i of d.tasks)
      if (
        i.role === g.role &&
        i.givenAt <= g.cardOpened &&
        i.status !== "yarida" &&
        (!most || newer(i, most))
      )
        most = i;
    if (!most || most.status === "onay") return null;
    if (!most.result?.trim() && g.result) most.result = trim(g.result);
    most.deliveredAt ??= g.time;
    most.status = "onay";
    most.followUpAt = null;
    most.updatedAt = g.time;
    return most.no;
  });
}

/** Teslim bloğunun ilk satırı: düz mesajla gönderilen sonucu tanımak için. */
export const RESULT_LINE = /^\s*(?:\[[^\]\n]*\]\s*)*(?:Bitti|Done):/m;

/**
 * Çalışan `is teslim` yerine düz mesajla teslim bloğu gönderdi (kanca görür): açık iş "teslim"e geçer.
 * `no` yoksa rolün son işi. Teslimli/onaylı/yarıda iş ya da bu andan sonra dokunulmuş iş değişmez.
 * Değişen kaydı, yoksa null döner.
 */
export function writePlainResult(
  stateDir: string,
  g: { role: string; no?: number | null; text: string; time: number },
): TaskRecord | null {
  if (!RESULT_LINE.test(g.text)) return null;
  return changeLedger(stateDir, (d) => {
    const task = g.no != null ? d.tasks.find((i) => i.no === g.no) : lastTask(d, g.role);
    if (!task || task.role !== g.role || !OPEN_STATES.has(task.status) || task.updatedAt > g.time)
      return null;
    task.result = trim(g.text.trim());
    task.deliveredAt = g.time;
    task.status = "teslim";
    task.followUpAt = null;
    task.updatedAt = g.time;
    return { ...task };
  });
}

/** İş değişiminde devir notunun sonucu (is-degisimi.ts). */
export function writeHandoverNote(stateDir: string, no: number, written: boolean): void {
  changeLedger(stateDir, (d) => {
    const task = d.tasks.find((i) => i.no === no);
    if (task) task.handoverNote = written;
  });
}
