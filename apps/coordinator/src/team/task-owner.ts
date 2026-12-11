// İş sahibi ve yazışma yönlendirmesi (2026-10-30; kural 2026-11-16'da değişti). Koordinatör çalışana
// SendMessage attığında (iş değişimi kancası, is-degisimi.ts) işi kimin verdiği
// `<stateDir>/is-sahipleri.json`'a, o koordinatörün son görülme zamanı `koordinatorler.json`'a yazılır.
// Çalışan terminalindeki PreToolUse kancası (aşağıdaki betik) koordinatöre giden SendMessage'ı düzeltir:
// - düz `koordinator` genel koordinatördür; proje koordinatörü yalnız kendi adıyla (`koordinator-<proje>`)
//   ya da mesajın `[<proje>]` etiketiyle hedeflenir (etiket adresten önce gelir);
// - `[workspace]` gibi genel koordinatöre katılan proje etiketi ve eski `koordinator-workspace` adı genele;
// - etiketin proje koordinatörü yakın zamanda görülmediyse (oturumu yok) ya da aynı mesaj o adrese az önce
//   çevrilip yeniden gönderildiyse (oturum düşmüş) mesaj genel koordinatöre gider; döngü olmaz.
// Eski hata: kanca etikete bakmadan her `koordinator` mesajını son iş verene çeviriyordu; çalışanın
// `[workspace]` cevabı, son işi robot-projesi verdiği için robot-projesi koordinatörüne düşüyordu.
// Her düzeltme `<stateDir>/yonlendirme.ndjson`'a bir satır yazılır. `uds:` adresine dokunulmaz.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FOLDERS, stateFile } from "@workspace/shared/yerlesim";
import {
  withBothKeys,
  withNewKeys,
  type KeyTable,
  envValue,
  OLD_ROLES,
  GENERAL_COORDINATOR_PROJECTS,
  WORKER_COUNT_MAX,
} from "@workspace/shared";
import { OPEN_STATES, TASK_LEDGER_FILE, LOCK_STALE_MS, TEXT_MAX, RESULT_LINE } from "./task-ledger";

export interface TaskOwner {
  /** İşi veren koordinatörün oturum adı (SendMessage adresi; deneme öneki dahil). */
  coordinator: string;
  /** İşin proje etiketi (mesajın `[<proje>]` etiketi ya da proje oturumunun slug'ı); genelde null. */
  project: string | null;
  topic: string | null;
  time: number;
}

/** Eski (Türkçe) alan adları → yeni adlar (alan 12): sahipler dosyası ve yönlendirme günlüğü satırı. */
export const OWNER_LEGACY_KEYS: KeyTable = {
  koordinator: "coordinator",
  proje: "project",
  konu: "topic",
  zaman: "time",
};
export const REDIRECT_LEGACY_KEYS: KeyTable = {
  rol: "role",
  tur: "kind",
  eski: "from",
  yeni: "to",
  etiket: "label",
  neden: "reason",
  imza: "signature",
  hata: "error",
  yer: "place",
  dosya: "file",
};
// alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
const toStoredOwner = (o: TaskOwner): unknown => withBothKeys(o, OWNER_LEGACY_KEYS);

export const TASK_OWNER_FILE = "is-sahipleri.json";
export const REDIRECT_LOG = "yonlendirme.ndjson";
export const TASK_OWNER_HOOK_FILE = "task-owner-hook.mjs";
/** Eski kanca adı: açık terminallerin ayarı hâlâ bunu çağırır; içinde yeni dosyaya yönlendirme var. */
export const OLD_TASK_OWNER_HOOK_FILE = "is-sahibi-kancasi.mjs";
/** Koordinatör oturum adı → son görülme (ms). Kanca bununla proje oturumunun var olduğunu anlar. */
export const COORDINATORS_FILE = "koordinatorler.json";
/** Bu süreden eski görülen proje koordinatörüne etiketle yönlendirilmez (oturumu kapanmış sayılır). */
export const COORDINATOR_LIVE_MS = 12 * 60 * 60 * 1000;
/** Aynı mesaj bu süre içinde aynı adrese yeniden çevrilecekse önceki gönderim düşmüştür: genele bırak. */
export const RETRY_MS = 3 * 60 * 1000;

export const taskOwnerFile = (stateDir: string): string => stateFile(stateDir, TASK_OWNER_FILE);
export const redirectLog = (stateDir: string): string => stateFile(stateDir, REDIRECT_LOG);
/** Kancanın eski/yeni dosya adı çifti (kanca kendi çözer: yeni varsa yeni, yoksa eski). */
const nameOf = (old: string): string => JSON.stringify([FOLDERS[`veri/ekip/${old}`]!.yeni, old]);

export function readTaskOwners(stateDir: string): Record<string, TaskOwner> {
  const file = taskOwnerFile(stateDir);
  if (!existsSync(file)) return {};
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v).map(([id, o]) => [id, withNewKeys<TaskOwner>(o, OWNER_LEGACY_KEYS)]),
    );
  } catch {
    return {};
  }
}

/** Kanca yarım dosya okumasın: geçici dosya + rename. */
function writeAtomic(file: string, data: unknown): void {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(data, null, 2));
  renameSync(temporary, file);
}

export function readCoordinators(stateDir: string): Record<string, number> {
  const file = stateFile(stateDir, COORDINATORS_FILE);
  if (!existsSync(file)) return {};
  try {
    const v = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** Rolün iş sahibini yazar (en yeni iş kazanır) ve işi veren koordinatörün görülme zamanını tazeler. */
export function saveTaskOwner(stateDir: string, roleId: string, owner: TaskOwner): void {
  const owners = { ...readTaskOwners(stateDir), [roleId]: owner };
  writeAtomic(
    taskOwnerFile(stateDir),
    Object.fromEntries(Object.entries(owners).map(([id, o]) => [id, toStoredOwner(o)])),
  );
  writeAtomic(stateFile(stateDir, COORDINATORS_FILE), {
    ...readCoordinators(stateDir),
    [owner.coordinator]: owner.time,
  });
}

/**
 * Koordinatör oturum adından proje slug'ı: `koordinator-<slug>` → slug, `koordinator` → null
 * (deneme öneki olabilir).
 */
export function coordinatorProject(name: string): string | null {
  return /koordinator-(.+)$/i.exec(name)?.[1]?.toLowerCase() ?? null;
}

export interface RedirectRecord {
  ts: number;
  role: string;
  /** "yonlendirildi" | "etiket" | "uds" */
  kind: string;
  from: string;
  to?: string;
  label?: string;
  reason?: string;
  signature?: string;
  no?: number;
}

export function readRedirects(stateDir: string): RedirectRecord[] {
  const file = redirectLog(stateDir);
  if (!existsSync(file)) return [];
  const out: RedirectRecord[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(withNewKeys<RedirectRecord>(JSON.parse(line), REDIRECT_LEGACY_KEYS));
    } catch {
      // yarım satır: atlanır
    }
  }
  return out;
}

/** Çalışan oturum adları ve eski uzman takma adları (kanca bunlara giden mesajı durdurur). */
const WORKER_ADDRESSES = [
  // Ayardaki sayıdan bağımsız: kanca betiği diske yazılır, sayı sonradan artabilir.
  ...Array.from({ length: WORKER_COUNT_MAX }, (_, i) => `calisan${i + 1}`),
  ...Object.keys(OLD_ROLES),
];

/**
 * Çalışan kancası: girdi stdin'den (PreToolUse, SendMessage). argv: sahipler dosyası, günlük, rol, öneki.
 * Değişiklik varsa `updatedInput` döner; yoksa hiçbir şey yazmaz. Hata yutulur (mesaj yine gider).
 */
export const TASK_OWNER_HOOK = `import { appendFileSync, closeSync, existsSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
const [sahipDosyasi, gunluk, rol, onek = ""] = process.argv.slice(2);
const sade = (ad) => ad.replace(/\\s*\\[[^\\]]*\\]\\s*$/, "").trim();
const onekSiz = (ad) => (onek && ad.startsWith(onek) ? ad.slice(onek.length) : ad);
const kProje = (ad) => /^koordinator-(.+)$/i.exec(ad)?.[1]?.toLowerCase() ?? null;
// Ayrı oturumu olmayan (genel koordinatöre katılan) projenin adresi genel koordinatördür.
const genele = new Set(${JSON.stringify(GENERAL_COORDINATOR_PROJECTS)});
const genel = onek + "koordinator";
// Çalışandan çalışana mesaj yasak (tek muhatap koordinatör): kodla durdurulur, istem metnine bırakılmaz.
const calisanlar = new Set(${JSON.stringify(WORKER_ADDRESSES)});
const CANLI_MS = ${COORDINATOR_LIVE_MS};
const TEKRAR_MS = ${RETRY_MS};
const simdi = Date.now();
const ozet = (m) => {
  let h = 0;
  for (let i = 0; i < m.length; i++) h = (h * 31 + m.charCodeAt(i)) | 0;
  return m.length + ":" + h;
};
// alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma): her satır eski ve yeni adlarla yazılır.
const YENI_AD = ${JSON.stringify(REDIRECT_LEGACY_KEYS)};
const ciftAd = (o) => {
  const c = { ...o };
  for (const [k, v] of Object.entries(o)) if (YENI_AD[k] && !(YENI_AD[k] in c)) c[YENI_AD[k]] = v;
  return c;
};
const yaz = (o) => {
  try {
    appendFileSync(gunluk, JSON.stringify(ciftAd({ ts: simdi, rol, ...o })) + "\\n");
  } catch (e) {
    try { process.stderr.write("is-sahibi-kancasi: could not write to log: " + e + "\\n"); } catch {}
  }
};
// Yok olan dosya beklenen durumdur; okunamayan/bozuk dosya günlüğe düşer (sessiz yutulmaz).
const json = (dosya) => {
  try {
    return JSON.parse(readFileSync(dosya, "utf8")) ?? {};
  } catch (e) {
    if (e?.code !== "ENOENT") yaz({ tur: "hata", yer: "okuma", dosya, hata: String(e?.message ?? e) });
    return {};
  }
};
const klasor = dirname(sahipDosyasi);
// Ad çifti [yeni, eski]: diskte yeni varsa yeni, yoksa eski varsa eski; ikisi de yoksa klasör "team" ise yeni.
const yer = ([yeni, eski]) => existsSync(join(klasor, yeni)) ? join(klasor, yeni) : existsSync(join(klasor, eski)) ? join(klasor, eski) : join(klasor, basename(klasor).toLowerCase() === "team" ? yeni : eski);
let sonSatirlar = null;
const gunlukSatirlari = () => {
  if (sonSatirlar) return sonSatirlar;
  try {
    sonSatirlar = readFileSync(gunluk, "utf8").trim().split("\\n").slice(-200);
  } catch (e) {
    if (e?.code !== "ENOENT") yaz({ tur: "hata", yer: "gunluk", hata: String(e?.message ?? e) });
    sonSatirlar = [];
  }
  return sonSatirlar;
};
// Aynı mesaj bu adrese az önce çevrildiyse önceki gönderim düşmüştür (oturum yok): döngü olmasın.
const dustuMu = (aday, imza) => gunlukSatirlari().some((s) => {
  try {
    const k = JSON.parse(s);
    return k.rol === rol && k.yeni === aday && k.imza === imza && simdi - k.ts < TEKRAR_MS;
  } catch { return false; }
});
const canliMi = (ad) => {
  const g = Number(json(yer(${nameOf(COORDINATORS_FILE)}))[ad]) || 0;
  return g > 0 && simdi - g < CANLI_MS;
};
// Düz mesajla gelen teslim bloğu (is teslim kullanılmadı): açık iş defterde "teslim"e geçer
// (is-defteri.ts duzSonucYaz ile aynı kural; kilit + geçici dosya + rename aynı protokol).
const SONUC = new RegExp(${JSON.stringify(RESULT_LINE.source)}, "m");
const ACIK = new Set(${JSON.stringify([...OPEN_STATES])});
const duzSonuc = (mesaj, isNo) => {
  if (!SONUC.test(mesaj)) return;
  const yol = yer(${nameOf(TASK_LEDGER_FILE)});
  const kilit = yol + ".kilit";
  const basla = Date.now();
  for (;;) {
    try {
      closeSync(openSync(kilit, "wx"));
      break;
    } catch (e) {
      // EPERM/EACCES/EBUSY: Windows'ta yeni silinen kilit "silinmeyi bekliyor"; meşgul say, bekle.
      if (!["EEXIST", "EPERM", "EACCES", "EBUSY"].includes(e?.code)) throw e;
    }
    try {
      if (Date.now() - statSync(kilit).mtimeMs > ${LOCK_STALE_MS}) {
        unlinkSync(kilit);
        continue;
      }
    } catch {
      // kilit bu arada kalktı ya da silinmeyi bekliyor: aşağıda kısa bekle, süre denetimi atlanmasın
    }
    if (Date.now() - basla > 2000) {
      yaz({ tur: "hata", yer: "duz-sonuc", hata: "could not acquire ledger lock" });
      return;
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  try {
    const d = JSON.parse(readFileSync(yol, "utf8"));
    const isler = Array.isArray(d?.isler) ? d.isler : [];
    let is = null;
    if (isNo) is = isler.find((i) => i && i.no === isNo) ?? null;
    else
      for (const i of isler)
        if (i && i.rol === rol && (!is || i.guncellendi > is.guncellendi || (i.guncellendi === is.guncellendi && i.no > is.no))) is = i;
    if (!is || is.rol !== rol || !ACIK.has(is.durum) || is.guncellendi > simdi) return;
    const metin = mesaj.trim();
    is.sonuc = metin.length > ${TEXT_MAX} ? metin.slice(0, ${TEXT_MAX}) + "…" : metin;
    is.teslimZamani = simdi;
    is.durum = "teslim";
    is.devamGeldi = null;
    is.guncellendi = simdi;
    // alan 12: defter çift yazılır; isler eski biçim (kanca bunu okur), tasks yeni biçim aynalanır.
    const yeniKayit = Array.isArray(d.tasks) ? d.tasks.find((i) => i && i.no === is.no) : null;
    if (yeniKayit) Object.assign(yeniKayit, { result: is.sonuc, deliveredAt: is.teslimZamani, status: is.durum, followUpAt: null, updatedAt: simdi });
    const gecici = yol + "." + process.pid + ".tmp";
    writeFileSync(gecici, JSON.stringify(d, null, 2));
    renameSync(gecici, yol);
    yaz({ tur: "duz-sonuc", no: is.no });
  } finally {
    try {
      unlinkSync(kilit);
    } catch {}
  }
};
try {
  let girdi = "";
  for await (const parca of process.stdin) girdi += parca;
  const j = JSON.parse(girdi);
  const t = j.tool_input ?? {};
  if (typeof t.to !== "string" || typeof t.message !== "string") process.exit(0);
  const to = sade(t.to);
  // Ara sonuç kimseye mesajla gitmez (2026-12-02): is ara deftere ve sohbetteki adımlara yazar;
  // koordinatöre giden her mesaj ona bir tur harcatır. Koordinatöre yalnız soru, teslim ve hata gider.
  if (/^\\s*(?:\\[[^\\]\\n]*\\]\\s*)*(?:Ara sonuç|Progress)\\s*:/i.test(t.message)) {
    yaz({ tur: "ara-engellendi", eski: t.to });
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Mensyn: a progress update is not sent as a message; task progress writes it to the log and the steps " +
          "in the chat, that is enough (if you have not: task progress <text>). Only questions (task ask), " +
          "submissions (task submit) and errors go to the coordinator.",
      },
    }));
    process.exit(0);
  }
  if (/^uds:/i.test(to)) {
    yaz({ tur: "uds", eski: t.to });
    process.exit(0);
  }
  const hedef = onekSiz(to).toLowerCase();
  if (calisanlar.has(hedef)) {
    yaz({ tur: "calisana-engellendi", eski: t.to });
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "Mensyn: agents do not send each other messages, work or questions; your only counterpart is the coordinator. " +
          "Use task submit / task progress for results and task ask for questions; if you need to touch another agent's work, write to the coordinator.",
      },
    }));
    process.exit(0);
  }
  if (!/^koordinator(-[a-z0-9._-]+)?$/.test(hedef)) process.exit(0);
  const etiket = /^\\s*\\[([a-z0-9._-]+)\\]/i.exec(t.message)?.[1]?.toLowerCase() ?? null;
  // İş numarası: mesajın başındaki etiketlerden biri [#<no>] (is teslim / is ara / is soru yazar).
  const isNo = Number(/^\\s*(?:\\[[^\\]\\n]*\\]\\s*)*?\\[#(\\d+)\\]/.exec(t.message)?.[1]) || null;
  const hedefProje = kProje(hedef);
  const imza = ozet(t.message);
  let yeniTo = t.to;
  let yeniMesaj = t.message;
  let neden = "";
  const isKaydi = isNo
    ? (json(yer(${nameOf(TASK_LEDGER_FILE)})).isler ?? []).find((i) => i && i.no === isNo && i.rol === rol)
    : null;
  if (isNo && !isKaydi) yaz({ tur: "is-yok", eski: t.to, no: isNo });
  try {
    duzSonuc(t.message, isNo);
  } catch (e) {
    yaz({ tur: "hata", yer: "duz-sonuc", hata: String(e?.message ?? e) });
  }
  if (isKaydi && typeof isKaydi.koordinator === "string" && isKaydi.koordinator) {
    // İş defteri kesindir: cevap işi veren koordinatöre; o oturum yoksa ya da düştüyse genele.
    const aday = isKaydi.koordinator;
    const adayProje = kProje(onekSiz(aday).toLowerCase());
    const genelMi = !adayProje || genele.has(adayProje);
    const dustu = !genelMi && dustuMu(aday, imza);
    const hedefSon = genelMi ? genel : canliMi(aday) && !dustu ? aday : genel;
    if (hedefSon !== t.to) {
      yeniTo = hedefSon;
      neden = hedefSon === aday ? "is-no" : dustu ? "is-no-oturum-dustu" : "is-no-oturum-yok";
    }
    const isProje = isKaydi.proje ?? adayProje;
    if (!etiket && isProje) yeniMesaj = "[" + isProje + "] " + t.message;
  } else if (hedefProje && genele.has(hedefProje)) {
    // Katılan projenin eski oturum adı artık yok: genel koordinatöre, etiketiyle.
    yeniTo = genel;
    neden = "katilmis";
    if (!etiket) yeniMesaj = "[" + hedefProje + "] " + t.message;
  } else if (etiket && genele.has(etiket)) {
    // [workspace]: genel koordinatörün işi, adres ne olursa olsun.
    if (hedef !== "koordinator") {
      yeniTo = genel;
      neden = "genel-etiket";
    }
  } else if (etiket && hedefProje !== etiket) {
    // Etiket bir proje koordinatörünü gösteriyor olabilir: oturumu yakın zamanda görüldüyse ona.
    const aday = onek + "koordinator-" + etiket;
    const dustu = dustuMu(aday, imza);
    if (canliMi(aday) && !dustu) {
      yeniTo = aday;
      neden = "etiket";
    } else if (hedef !== "koordinator") {
      yeniTo = genel;
      neden = dustu ? "oturum-dustu" : "oturum-yok";
    } else if (dustu) {
      yaz({ tur: "genelde-kaldi", eski: t.to, etiket, neden: "oturum-dustu" });
    }
  } else if (hedefProje && !etiket) {
    // Proje koordinatörüne açıkça yazılmış etiketsiz mesaj: adres doğru, projesi etiketlenir.
    yeniMesaj = "[" + hedefProje + "] " + t.message;
    yaz({ tur: "etiket", eski: t.to, etiket: hedefProje });
  }
  if (yeniTo !== t.to) yaz({ tur: "yonlendirildi", eski: t.to, yeni: yeniTo, neden, imza, ...(isNo ? { no: isNo } : {}) });
  if (yeniTo === t.to && yeniMesaj === t.message) process.exit(0);
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      permissionDecisionReason: "Mensyn: coordinator address corrected",
      updatedInput: { ...t, to: yeniTo, message: yeniMesaj },
    },
  }));
} catch (e) {
  // Mesaj yine (düzeltilmeden) gider; neden günlükte kalır.
  yaz({ tur: "hata", yer: "kanca", hata: String(e?.stack ?? e).slice(0, 2000) });
}
`;

/**
 * Diskteki kanca kopyası bu koddakinden farklıysa yolunu döner (yoksa ya da aynıysa null). Kopyayı
 * terminal sunucusu her oturum açılışında kendi (açıldığı commit'teki) koduyla yazar.
 */
export function isHookCopyOld(stateDir: string): string | null {
  const file = join(stateDir, TASK_OWNER_HOOK_FILE);
  try {
    return readFileSync(file, "utf8") === TASK_OWNER_HOOK ? null : file;
  } catch {
    return null; // henüz yazılmadı
  }
}

/** Kanca komutu; yollar `/` ile (kanca kabuğu ters bölüyü kaçış sayabilir). */
export function taskOwnerHookCommand(stateDir: string, roleId: string): string {
  const path = (p: string) => `"${p.replace(/\\/g, "/")}"`;
  const prefix = envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? "";
  return [
    path(process.execPath),
    path(join(stateDir, TASK_OWNER_HOOK_FILE)),
    path(taskOwnerFile(stateDir)),
    path(redirectLog(stateDir)),
    roleId,
    ...(prefix ? [`"${prefix}"`] : []),
  ].join(" ");
}
