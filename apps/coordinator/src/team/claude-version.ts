// Ekip terminallerinin Claude Code sürümü: güvenli otomatik yükseltme (2026-11-14).
// Paylaşılan node_modules\claude.exe kendini güncellemez (DISABLE_AUTOUPDATER, 2026-10-07 olayı);
// bunun yerine günde bir npm'de daha yeni `@anthropic-ai/claude-agent-sdk-win32-x64` aranır, çalışan
// exe'ye dokunmadan veri\claude-surumleri\<sürüm>\ altına kurulur ve `--version` ile denenir. Ekip
// boşken etkin sürüm olur; açık terminaller eski exe'yle sürer, yeni açılanlar yenisini kullanır.
// Açılışta tekrarlı hata veren sürüm süreli işaretlenir ve bir öncekine dönülür; yalnız bir yedek kalır.
//
// Dosyalar (klasör: veri\claude-surumleri):
//   durum.json        — tek yazar: koordinatör süreci (ClaudeGuncelleyici)
//   kotu-<sdk>.json   — açılışta/denemede çöken sürüm; süreli (terminal sunucusu ve koordinatör yazar)
//   tetik.json        — terminal çıktısında "bu modeli desteklemiyor" görüldü (terminal sunucusu)
//   terminaller.json  — her terminalin son açılışta kullandığı sürüm (terminal sunucusu)
import { dataPlaceResolve, keyedResolve } from "@workspace/shared/yerlesim";

/** Sürüm klasöründeki dosya (eski adla; çözümleyici diskteki adı seçer). */
const versionFile = (root: string, oldName: string): string =>
  keyedResolve(root, "veri/claude-surumleri", oldName);
import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  roleLabel,
  storedRead,
  storedWrite,
  VERSION_STATUS_KEYS,
  VERSION_TRIGGER_KEYS,
  BAD_VERSION_KEYS,
  TERMINAL_VERSION_KEYS,
  type KeyTable,
} from "@workspace/shared";

export const PAKET = "@anthropic-ai/claude-agent-sdk-win32-x64";
const EXE = process.platform === "win32" ? "claude.exe" : "claude";
export const CHECK_INTERVAL_MS = 24 * 60 * 60_000;
/** Ağ yok / npm hatası: bir saat sonra yeniden denenir. */
export const ERROR_INTERVAL_MS = 60 * 60_000;
/** Aynı sürüm hatası için en sık tetik. */
export const TRIGGER_INTERVAL_MS = 10 * 60_000;

export interface VersionRecord {
  /** npm paket sürümü (0.3.N). */
  sdk: string;
  /** `claude --version` çıktısındaki Claude Code sürümü (2.1.N). */
  cli: string;
  yol: string;
}

export interface VersionStatus {
  aktif?: VersionRecord;
  yedek?: VersionRecord;
  /** Kurulup denenmiş, ekibin boşa düşmesini bekleyen sürüm. */
  bekleyen?: VersionRecord;
  /** package-lock ile gelen exe (node_modules) — her zaman son çare. */
  paket?: VersionRecord;
  sonKontrol?: string;
  sonBasarili?: string;
  sonSonuc?: string;
  enYeni?: string;
  /** İşareti süren kötü sürümler (kotu-<sdk>.json dosyalarından türetilir; süre bitince düşer). */
  kotu: string[];
  /** Silinemeyen (çalışan exe'si açık) eski klasörler; sonra yeniden denenir. */
  silinecek: string[];
  /** ekip durum uyarısı (çözülünce kalkar). */
  uyari?: string;
  /** İşlenen son tetiğin zamanı. */
  sonTetik?: string;
  /** Kurulumu ortam hatasıyla (dosya kilidi, npm) üst üste düşen sürüm; başarıda silinir. */
  ortamHatasi?: { sdk: string; sayi: number; hata: string };
}

export interface VersionTrigger {
  zaman: string;
  rol: string;
  mevcut: string;
  gereken: string;
}

// ---------- sürüm karşılaştırma ----------

export function versionCompare(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

const mainSmall = (v: string) => v.split(".").slice(0, 2).join(".");

/** SDK 0.3.N ↔ Claude Code 2.1.N (birlikte yayımlanıyor; 0.3.325 → 2.1.325 doğrulandı). */
export function cliEstimated(sdk: string): string {
  const patch = sdk.split(".")[2];
  return patch ? `2.1.${patch}` : sdk;
}

// ---------- dosyalar ----------

/** Sürüm klasörü: test/ortam önceliği, yoksa veri\claude-surumleri (DB_PATH'in yanında). */
export function versionFolder(env: NodeJS.ProcessEnv = process.env): string | null {
  const folder = env.WORKSPACE_CLAUDE_VERSIONS ?? env.WORKSPACE_CLAUDE_SURUMLERI;
  if (folder) return folder;
  return env.DB_PATH ? dataPlaceResolve(dirname(env.DB_PATH), "claude-surumleri") : null;
}

function readJson<T>(path: string, table?: KeyTable): T | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
    return (table ? storedRead(raw, table) : raw) as T;
  } catch {
    return null;
  }
}

/** Yarım yazılmış dosya okunmasın: önce geçici dosyaya, sonra yeniden adlandırma. */
function writeJson(path: string, data: unknown, table?: KeyTable): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  writeFileSync(temporary, JSON.stringify(table ? storedWrite(data, table) : data, null, 2));
  renameSync(temporary, path);
}

export function readStatus(root: string): VersionStatus {
  const d =
    readJson<Partial<VersionStatus>>(versionFile(root, "durum.json"), VERSION_STATUS_KEYS) ?? {};
  return { ...d, kotu: d.kotu ?? [], silinecek: d.silinecek ?? [] };
}

export function writeStatus(root: string, d: VersionStatus): void {
  writeJson(versionFile(root, "durum.json"), d, VERSION_STATUS_KEYS);
}

// ---------- kötü işaretleri (süreli; 2026-11-30) ----------
//
// 2026-11-24 ve 11-29: Windows kapanırken terminaller 0x40010004 ile toplu kapandı, 3 sn sonraki
// yeniden açılışlar 0xC0000142 (STATUS_DLL_INIT_FAILED) verdi ve eski kod 2.1.329–332'yi kalıcı
// kötü saydı; sürümler sağlamdı (veri\gecici\surum-hatasi\rapor.md). Artık işaret süreli, aynı
// anda iki sürüm düşerse ortak neden sayılır ve eski kodun ortam koduyla yazdığı işaretler geçersiz.

/** İlk işaretin süresi; aynı sürüm yeniden işaretlenirse ikiye katlanır (en çok 8 kat). */
export const BAD_DURATION_MS = 7 * 24 * 60 * 60_000;
const BAD_LAYER_MAX = 8;
/** Terminal bir sürümü işaretleyip döndüğü sürüm de bu süre içinde düşerse ortak neden varsayılır. */
export const CHAIN_MS = 5 * 60_000;
/**
 * Sürümden değil ortamdan gelen çıkış kodları: 0xC0000142 STATUS_DLL_INIT_FAILED (kapanan oturumda
 * açılan süreç), 0x40010004 (konsol oturumu sonlandırıldı). Node-pty işaretli tamsayı verir.
 */
export const ENV_CODES: ReadonlySet<number> = new Set([-1073741502, 0xc0000142, 0x40010004]);
/** Sürümden değil dosya sisteminden gelen kurulum hataları (kilitli dosya/klasör). */
const ENV_ERROR = /\b(EPERM|EACCES|EBUSY|ENOTEMPTY)\b.*\b(rename|rmdir|unlink|scandir|lstat)\b/;

export interface BadRecord {
  zaman: string;
  neden: string;
  /** Yeni biçim (2026-11-30). Yoksa eski kodun kaydı. */
  bitis?: string;
  /** "acilis": terminal açılışı; "deneme": kurulumdan sonra `--version`. */
  tur?: "acilis" | "deneme";
  kod?: number;
  /** Bu sürümün kaçıncı işareti (süre buna göre katlanır). */
  sayi?: number;
  /** Ortak neden anlaşılınca geri çekildi (dosya iz için kalır). */
  gecersiz?: string;
}

function badPath(root: string, sdk: string): string {
  return versionFile(root, `kotu-${sdk}.json`);
}

function badRecords(root: string): Map<string, BadRecord> {
  const m = new Map<string, BadRecord>();
  try {
    for (const f of readdirSync(root)) {
      const e = /^(?:kotu|bad)-(.+)\.json$/.exec(f);
      const k = e && readJson<BadRecord>(join(root, f), BAD_VERSION_KEYS);
      if (e && k?.zaman) m.set(e[1]!, k);
    }
  } catch {
    // klasör yok
  }
  return m;
}

/**
 * İşaretin bittiği an; geçersizse null. Eski kayıt (bitis yok): ortam koduyla yazıldıysa geçersiz
 * (11-24/11-29 olayı), değilse ilk süreyle.
 */
export function badEnd(k: BadRecord): number | null {
  if (k.gecersiz) return null;
  // 2026-12-01: kurulum klasörünün yeniden adlandırılması dosya kilidine (EPERM) takıldı ve sürüm
  // 7 gün kötü sayıldı; sorun sürümde değil ortamdaydı. Böyle deneme kayıtları geçersiz.
  if (k.tur === "deneme" && ENV_ERROR.test(k.neden)) return null;
  if (k.bitis) return Date.parse(k.bitis);
  if ([...ENV_CODES].some((c) => k.neden.includes(String(c)))) return null;
  return Date.parse(k.zaman) + BAD_DURATION_MS;
}

/** Süresi dolmamış kötü işaretleri (sdk → bitiş). */
export function badMarks(root: string, now = Date.now()): Map<string, number> {
  const m = new Map<string, number>();
  for (const [sdk, k] of badRecords(root)) {
    const b = badEnd(k);
    if (b !== null && now < b) m.set(sdk, b);
  }
  return m;
}

/** Açılışta ya da denemede çöken, işareti sürmekte olan sürümler. */
export function badVersions(root: string, now = Date.now()): Set<string> {
  return new Set(badMarks(root, now).keys());
}

export type MarkResult =
  | { durum: "isaretlendi"; bitis: number }
  /** Az önce başka bir sürüm de açılmadı: ortak neden; ikisi de işaretsiz kalır. */
  | { durum: "zincir"; diger: string };

export function markBad(
  root: string,
  sdk: string,
  reason: string,
  s: {
    tur?: "acilis" | "deneme";
    kod?: number;
    now?: number;
    /** Bu terminalin az önce işaretleyip döndüğü sürüm (zincir denetimi). */
    backReturned?: string;
  } = {},
): MarkResult {
  const now = s.now ?? Date.now();
  const turn = s.tur ?? "acilis";
  const records = badRecords(root);
  // Zincir: terminal az önce `geriDonulen`'i işaretleyip bu sürüme döndü ve bu sürüm de sağlam
  // açılamadı. (Başka terminalde sağlam çalışan yedek sonra düşerse zincir değildir.)
  const other = s.backReturned;
  const min = other && other !== sdk ? records.get(other) : undefined;
  if (
    turn === "acilis" &&
    min?.tur === "acilis" &&
    !min.gecersiz &&
    Math.abs(now - Date.parse(min.zaman)) <= CHAIN_MS
  ) {
    writeJson(
      badPath(root, other!),
      {
        ...min,
        gecersiz: `shared cause: ${sdk} also failed to start after it at ${new Date(now).toISOString()}`,
      },
      BAD_VERSION_KEYS,
    );
    return { durum: "zincir", diger: other! };
  }
  const previous = records.get(sdk);
  const previousEnd = previous ? badEnd(previous) : null;
  // Aynı olayda (süren işaret) başka terminal de yazarsa sayı artmaz.
  const number =
    previous?.sayi && previousEnd !== null && now < previousEnd
      ? previous.sayi
      : (previous?.sayi ?? 0) + 1;
  const end = now + BAD_DURATION_MS * Math.min(2 ** (number - 1), BAD_LAYER_MAX);
  const record: BadRecord = {
    zaman: new Date(now).toISOString(),
    neden: reason,
    bitis: new Date(end).toISOString(),
    tur: turn,
    sayi: number,
    ...(s.kod !== undefined ? { kod: s.kod } : {}),
  };
  writeJson(badPath(root, sdk), record, BAD_VERSION_KEYS);
  return { durum: "isaretlendi", bitis: end };
}

export function writeTrigger(root: string, t: VersionTrigger): void {
  writeJson(join(root, "tetik.json"), t, VERSION_TRIGGER_KEYS);
}

export function readTrigger(root: string): VersionTrigger | null {
  return readJson<VersionTrigger>(join(root, "tetik.json"), VERSION_TRIGGER_KEYS);
}

export function writeTerminalVersion(root: string, role: string, record: VersionRecord): void {
  const path = versionFile(root, "terminaller.json");
  const all = readTerminalVersions(root);
  all[role] = { sdk: record.sdk, cli: record.cli, zaman: new Date().toISOString() };
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  writeJson(
    path,
    Object.fromEntries(
      Object.entries(all).map(([k, v]) => [k, storedWrite(v, TERMINAL_VERSION_KEYS)]),
    ),
  );
}

export function readTerminalVersions(
  root: string,
): Record<string, { sdk: string; cli: string; zaman: string }> {
  const raw = readJson<Record<string, unknown>>(versionFile(root, "terminaller.json")) ?? {};
  return Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, storedRead(v, TERMINAL_VERSION_KEYS)]),
  ) as Record<string, { sdk: string; cli: string; zaman: string }>;
}

/** Sürüm klasöründeki exe (npm --prefix düzeni). */
export function exePath(root: string, sdk: string): string {
  return join(root, sdk, "node_modules", ...PAKET.split("/"), EXE);
}

// ---------- seçim ----------

/** package-lock ile gelen exe ve sürümü. */
export function paketExe(): { sdk: string; yol: string } {
  const require = createRequire(import.meta.url);
  const pkg = require.resolve(`${PAKET}/package.json`);
  const sdk = (JSON.parse(readFileSync(pkg, "utf8")) as { version: string }).version;
  return { sdk, yol: join(dirname(pkg), EXE) };
}

export interface SelectionOptions {
  /** Yalnız bu ana.küçük SDK sürümündekiler (JS API'yi kullanan koordinatör kodu için). */
  compatible?: string;
  isExists?: (path: string) => boolean;
}

/**
 * Kullanılacak exe (saf): etkin sürüm sağlamsa o, değilse yedek; package-lock'taki exe daha yeniyse
 * (elle yükseltme) o. Çöken ya da dosyası olmayan sürüm atlanır.
 */
export function pickVersion(
  d: VersionStatus,
  bad: Set<string>,
  paket: VersionRecord,
  s: SelectionOptions = {},
): VersionRecord {
  const isExists = s.isExists ?? existsSync;
  const robust = (k?: VersionRecord): k is VersionRecord =>
    !!k &&
    !bad.has(k.sdk) &&
    isExists(k.yol) &&
    (!s.compatible || mainSmall(k.sdk) === mainSmall(s.compatible));
  const candidate = robust(d.aktif) ? d.aktif : robust(d.yedek) ? d.yedek : undefined;
  return candidate && versionCompare(candidate.sdk, paket.sdk) > 0 ? candidate : paket;
}

/** Klasör ayarlıysa durum dosyasına göre, değilse package-lock exe'si. */
export function activeVersion(
  s: { compatible?: boolean; env?: NodeJS.ProcessEnv } = {},
): VersionRecord {
  const p = paketExe();
  const root = versionFolder(s.env);
  const d = root ? readStatus(root) : { kotu: [], silinecek: [] };
  const paket: VersionRecord = {
    ...p,
    cli: d.paket?.sdk === p.sdk ? d.paket.cli : cliEstimated(p.sdk),
  };
  if (!root) return paket;
  return pickVersion(d, badVersions(root), paket, s.compatible ? { compatible: p.sdk } : {});
}

// ---------- erken uyarı: terminal çıktısı ----------

// Gerçek metin (2026-11-14, çalışan): "API Error: 400 Claude Code 2.1.283 does not support this model;
// version 2.1.290 or newer is required. Run 'claude update', …"
const VERSION_ERROR =
  /Claude Code (\d+\.\d+\.\d+) does not support this model[;,.]?\s*(?:version )?(\d+\.\d+\.\d+) or newer is required/i;

/**
 * Çıktıda sürüm hatası (saf). Yalnız hatadaki sürüm terminalin çalıştırdığı sürümse sayılır: bir
 * çalışanın ekrana bastığı dosya/test metni (başka sürüm numarasıyla) yanlış alarm vermez.
 */
export function extractVersionError(
  text: string,
  workerCli: string,
): { mevcut: string; gereken: string } | null {
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\s+/g, " ");
  const m = VERSION_ERROR.exec(plain);
  if (!m || m[1] !== workerCli) return null;
  return { mevcut: m[1]!, gereken: m[2]! };
}

// ---------- npm ve deneme ----------

export interface NpmClient {
  /** Kayıt defterindeki en yeni sürüm. */
  enYeni(paket: string): Promise<string>;
  /** `paket@surum`'u `hedef` klasörüne kurar (npm --prefix). */
  kur(paket: string, version: string, target: string): Promise<void>;
}

function run(
  file: string,
  args: string[],
  timeout: number,
  env?: NodeJS.ProcessEnv,
): Promise<string> {
  return new Promise((ok, reject) => {
    execFile(
      file,
      args,
      {
        timeout: timeout,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024,
        ...(env ? { env } : {}),
      },
      (err, stdout, stderr) => {
        if (err)
          reject(
            new Error(
              `${err.message.split("\n")[0]}${stderr ? ` · ${String(stderr).trim().slice(-300)}` : ""}`,
            ),
          );
        else ok(String(stdout));
      },
    );
  });
}

/** Sistemdeki npm (node'un yanındaki npm-cli.js; kabuk yok). Ağ: yalnız npm kayıt defteri. */
export function realNpm(): NpmClient {
  const cli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const npm = (args: string[], ms: number) => run(process.execPath, [cli, ...args], ms);
  return {
    async enYeni(paket) {
      const out = await npm(["view", paket, "version", "--json"], 60_000);
      const v = JSON.parse(out) as unknown;
      if (typeof v !== "string")
        throw new Error(`unexpected npm view output: ${out.slice(0, 100)}`);
      return v;
    },
    async kur(paket, version, target) {
      mkdirSync(target, { recursive: true });
      writeFileSync(join(target, "package.json"), '{"private":true}');
      await npm(
        [
          "install",
          `${paket}@${version}`,
          "--prefix",
          target,
          "--no-save",
          "--no-package-lock",
          "--no-audit",
          "--no-fund",
          "--ignore-scripts",
          "--loglevel=error",
        ],
        10 * 60_000,
      );
    },
  };
}

/** `claude --version` → Claude Code sürümü; açılmazsa hata. */
export async function tryReal(exe: string): Promise<string> {
  const env: NodeJS.ProcessEnv = { ...process.env, DISABLE_AUTOUPDATER: "1" };
  delete env.CLAUDECODE;
  const out = await run(exe, ["--version"], 60_000, env);
  const m = /(\d+\.\d+\.\d+)\s*\(Claude Code\)/.exec(out);
  if (!m) throw new Error(`unexpected --version output: ${out.trim().slice(0, 120)}`);
  return m[1]!;
}

// ---------- güncelleyici (koordinatör süreci) ----------

export interface UpdaterDependency {
  kok: string;
  npm: NpmClient;
  attempt: (exe: string) => Promise<string>;
  /** package-lock exe'si (test sahte verir). */
  paket: () => { sdk: string; yol: string };
  /** Ekipte çalışan (iş süren) terminal yok. */
  teamIdle: () => boolean;
  /** Koordinatöre sistem bildirimi; `acil`: sessiz değil. */
  notify: (text: string, urgent: boolean) => void;
  log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void };
  now?: () => number;
  /**
   * Aynı dakikalık turda çalışan günlük iş (ör. Anthropic güncellemeleri); ayrı zamanlayıcı kurulmaz.
   * Beklenmez: kendi aralığını ve meşgul durumunu kendisi tutar.
   */
  logTask?: () => Promise<unknown>;
  /** Klasör taşıma/silme (test kilit benzetir); varsayılan node:fs. */
  dosya?: FileOperations;
  /** Kilit yinelemesinde bekleme (test anında döner). */
  bekle?: (ms: number) => Promise<void>;
}

export interface FileOperations {
  tasi(source: string, target: string): void;
  sil(path: string): void;
}

const realFile: FileOperations = {
  tasi: renameSync,
  sil: (path) => rmSync(path, { recursive: true, force: true }),
};

/** Windows'ta dosya kilidinin (virüs tarayıcı, dizinleyici, yeni kapanan süreç) verdiği kodlar. */
const LOCK_CODES = new Set(["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"]);
/** Kilit yinelemesi: 100 ms'den katlanarak, toplam ~25 sn (graceful-fs'in rename yaklaşımı). */
export const LOCK_WAITS_MS = [100, 200, 400, 800, 1600, 3200, 6400, 12_800];

/**
 * Kilitli dosya hatasında bekleyip yineler; kilit sürerse son hatayı fırlatır. Kurulumdan hemen
 * sonra Defender gibi tarayıcılar yeni exe'yi birkaç saniye açık tutabilir (2026-12-01 EPERM).
 */
export async function ifLockedRepeat(
  task: () => void,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      task();
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      const ms = LOCK_WAITS_MS[i];
      if (!LOCK_CODES.has(code) || ms === undefined) throw err;
      await wait(ms);
    }
  }
}

/** Ortam hatası bu kadar üst üste sürerse uyarılır (tek seferlik kilit sessizce bir saat sonra denenir). */
export const ENV_WARNING_THRESHOLD = 3;

const hour = (ms: number) =>
  new Date(ms).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

export class ClaudeUpdater {
  private busy = false;

  constructor(private readonly d: UpdaterDependency) {}

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  durum(): VersionStatus {
    return readStatus(this.d.kok);
  }

  /** Dakikalık tur: geri dönüş, tetik, günlük kontrol, boşta geçiş, eski klasör temizliği. */
  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      let d = this.durum();
      // Süresi dolan ve geçersiz işaretler burada düşer (eski kodun kalıcı listesi dahil).
      d.kotu = [...badVersions(this.d.kok, this.now)].sort(versionCompare);
      d = await this.packageDiagnose(d);
      d = this.backReturn(d);
      const trigger = readTrigger(this.d.kok);
      // Terminal sunucusu tetiği terminal başına seyreltir; her yeni tetik bir kez işlenir.
      const urgent = !!trigger && trigger.zaman !== d.sonTetik;
      if (urgent) d.sonTetik = trigger.zaman;
      if (urgent || this.checkTime(d)) d = await this.kontrol(d, urgent ? trigger : null);
      if (d.bekleyen && (urgent || this.d.teamIdle())) d = this.gec(d, urgent);
      d = this.temizle(d);
      writeStatus(this.d.kok, d);
      this.logTask();
    } finally {
      this.busy = false;
    }
  }

  private logTask(): void {
    this.d.logTask?.().catch((err: unknown) => {
      this.d.log.warn({ hata: (err as Error).message }, "daily task failed");
    });
  }

  private checkTime(d: VersionStatus): boolean {
    if (!d.sonKontrol) return true;
    const elapsed = this.now - Date.parse(d.sonKontrol);
    // Bilinen daha yeni sürüm kurulamadı (ortam hatası ya da işareti düştü): günü beklemeden
    // hata aralığıyla yeniden denenir.
    if (elapsed >= ERROR_INTERVAL_MS && this.notBuiltNew(d)) return true;
    const successful = d.sonBasarili === d.sonKontrol;
    return elapsed >= (successful ? CHECK_INTERVAL_MS : ERROR_INTERVAL_MS);
  }

  private notBuiltNew(d: VersionStatus): boolean {
    if (!d.enYeni) return false;
    const bad = badVersions(this.d.kok, this.now);
    if (bad.has(d.enYeni)) return false;
    const best = d.bekleyen ?? pickVersion(d, bad, this.packageRecord(d));
    return versionCompare(d.enYeni, best.sdk) > 0;
  }

  /** package-lock exe'sinin Claude Code sürümü (sürüm değişince bir kez). */
  private async packageDiagnose(d: VersionStatus): Promise<VersionStatus> {
    const p = this.d.paket();
    if (d.paket?.sdk === p.sdk && d.paket.yol === p.yol) return d;
    try {
      return { ...d, paket: { ...p, cli: await this.d.attempt(p.yol) } };
    } catch {
      return { ...d, paket: { ...p, cli: cliEstimated(p.sdk) } };
    }
  }

  private packageRecord(d: VersionStatus): VersionRecord {
    const p = this.d.paket();
    return d.paket?.sdk === p.sdk ? d.paket : { ...p, cli: cliEstimated(p.sdk) };
  }

  /** Açılışta çöken etkin sürüm: yedeğe (yoksa package-lock exe'sine) dönülür. */
  private backReturn(d: VersionStatus): VersionStatus {
    const marks = badMarks(this.d.kok, this.now);
    const bad = new Set(marks.keys());
    const fresh = { ...d, kotu: [...bad].sort(versionCompare) };
    for (const k of ["bekleyen", "yedek"] as const)
      if (fresh[k] && bad.has(fresh[k].sdk)) delete fresh[k];
    if (!d.aktif || !bad.has(d.aktif.sdk)) return fresh;
    const old = d.aktif;
    if (fresh.yedek) fresh.aktif = fresh.yedek;
    else delete fresh.aktif;
    delete fresh.yedek;
    fresh.silinecek = [...new Set([...fresh.silinecek, old.sdk])];
    const now = pickVersion(fresh, bad, this.packageRecord(fresh));
    fresh.uyari = `Claude Code ${old.cli} failed on startup; rolled back to ${now.cli}`;
    fresh.sonSonuc = `${old.cli} failed on startup; rolled back to ${now.cli} (${hour(this.now)})`;
    this.d.log.warn({ kotu: old.sdk, now: now.sdk }, "claude version rolled back");
    this.d.notify(
      `System: Claude Code ${old.cli} failed repeatedly when a terminal started; the team went back to ${now.cli}. This version will not be installed until after ${hour(marks.get(old.sdk)!)}, then it is tried again (log: veri\\claude-surumleri).`,
      true,
    );
    return fresh;
  }

  /** npm'de daha yeni sürüm: ayrı klasöre kur, dene, beklemeye al. */
  private async kontrol(d: VersionStatus, trigger: VersionTrigger | null): Promise<VersionStatus> {
    const time = new Date(this.now).toISOString();
    const fresh: VersionStatus = { ...d, sonKontrol: time };
    const current = pickVersion(d, badVersions(this.d.kok, this.now), this.packageRecord(d));
    const best =
      d.bekleyen && versionCompare(d.bekleyen.sdk, current.sdk) > 0 ? d.bekleyen : current;
    let newest: string;
    try {
      newest = await this.d.npm.enYeni(PAKET);
    } catch (err) {
      const reason = (err as Error).message.slice(0, 200);
      fresh.sonSonuc = `npm unreachable (${reason}); will retry after ${hour(this.now + ERROR_INTERVAL_MS)}`;
      this.d.log.warn({ err: reason }, "claude version check: npm error");
      if (trigger) {
        fresh.uyari = `Claude Code ${trigger.mevcut} does not support this model (needs ≥ ${trigger.gereken}); npm unreachable`;
        this.d.notify(
          `System: the ${trigger.rol} terminal hit the error "Claude Code ${trigger.mevcut} does not support this model (≥ ${trigger.gereken})"; an upgrade was tried but npm was unreachable. Will retry in an hour.`,
          true,
        );
      }
      return fresh;
    }
    fresh.enYeni = newest;
    fresh.sonBasarili = time;
    if (versionCompare(newest, best.sdk) <= 0) {
      fresh.sonSonuc = `up to date (newest on npm: ${newest})`;
      if (!trigger) delete fresh.uyari; // eski sorun (geri dönüş, başarısız deneme) bir gün sonra kalkar
      if (trigger && versionCompare(best.cli, trigger.gereken) < 0) {
        fresh.uyari = `Claude Code ${trigger.mevcut} does not support this model (needs ≥ ${trigger.gereken}); no newer version on npm`;
        this.d.notify(
          `System: the ${trigger.rol} terminal hit the error "Claude Code ${trigger.mevcut} does not support this model (≥ ${trigger.gereken})"; the newest npm package is ${newest}, nothing newer exists. The role's model must be changed for now.`,
          true,
        );
      } else if (trigger) {
        this.d.notify(
          `System: the ${trigger.rol} terminal hit a Claude Code ${trigger.mevcut} version error; the team already has ${best.cli}. The terminal reopens on the new version once it goes idle.`,
          true,
        );
      }
      return fresh;
    }
    const badEnd = badMarks(this.d.kok, this.now).get(newest);
    if (badEnd !== undefined) {
      fresh.sonSonuc = `${newest} failed before; will retry after ${hour(badEnd)}`;
      if (!trigger) delete fresh.uyari;
      return fresh;
    }
    const built = await this.kur(newest);
    if ("hata" in built && built.ortam) {
      // Sürüm suçlanmaz: işaret yok, bir saat sonra yeniden denenir. Tek seferlik kilit sessiz geçer;
      // üst üste sürerse bir kez uyarılır (her denemede yeniden bildirilmez).
      const previous = d.ortamHatasi?.sdk === newest ? d.ortamHatasi.sayi : 0;
      const number = previous + 1;
      fresh.ortamHatasi = { sdk: newest, sayi: number, hata: built.hata.slice(0, 200) };
      fresh.sonSonuc = `${newest} could not be installed (environment, attempt ${number}): ${built.hata}; will retry after ${hour(this.now + ERROR_INTERVAL_MS)}`;
      this.d.log.warn(
        { sdk: newest, sayi: number, hata: built.hata },
        "claude version could not be installed (environment)",
      );
      if (number >= ENV_WARNING_THRESHOLD) {
        fresh.uyari = `Claude Code auto-update: ${newest} keeps failing to install (${built.hata.slice(0, 120)})`;
        if (previous < ENV_WARNING_THRESHOLD)
          this.d.notify(
            `System: Claude Code ${newest} has failed to install ${number} times in a row (${built.hata.slice(0, 160)}); the problem is the environment (file lock/npm), not the version. The team continues on ${best.cli}; retrying hourly.`,
            true,
          );
      } else if (!trigger) delete fresh.uyari;
      return fresh;
    }
    delete fresh.ortamHatasi;
    if ("hata" in built) {
      markBad(this.d.kok, newest, `--version check: ${built.hata.slice(0, 200)}`, {
        tur: "deneme",
        now: this.now,
      });
      fresh.kotu = [...badVersions(this.d.kok, this.now)].sort(versionCompare);
      fresh.sonSonuc = `${newest} could not be installed or started: ${built.hata}`;
      fresh.uyari = `Claude Code auto-update: trying ${newest} failed (${built.hata.slice(0, 120)})`;
      this.d.notify(
        `System: Claude Code package ${newest} was installed but the \`--version\` check failed (${built.hata.slice(0, 160)}); the team continues on ${best.cli}.`,
        true,
      );
      return fresh;
    }
    if (d.bekleyen && d.bekleyen.sdk !== built.sdk)
      fresh.silinecek = [...fresh.silinecek, d.bekleyen.sdk];
    fresh.bekleyen = built;
    fresh.sonSonuc = `${built.cli} installed and checked; the team switches when idle`;
    this.d.log.info({ sdk: built.sdk, cli: built.cli }, "claude new version installed");
    if (trigger) delete fresh.uyari;
    return fresh;
  }

  /**
   * `.kur`'a kurar, son yerine taşır, orada dener. Taşıma denemeden ÖNCE: yeni kapanan `--version`
   * süreci ve onu tarayan Defender exe'yi bir süre açık tutar, klasör o anda taşınamaz (2026-12-01
   * EPERM). Kurulumdan hemen sonraki taramaya karşı kilitte beklenip yinelenir.
   * `ortam`: hata sürümden değil (npm, dosya kilidi); sürüm işaretlenmez.
   */
  private async kur(sdk: string): Promise<VersionRecord | { hata: string; ortam: boolean }> {
    const target = join(this.d.kok, sdk);
    const temporary = `${target}.kur`;
    const fs = this.d.dosya ?? realFile;
    const repeat = (task: () => void) => ifLockedRepeat(task, this.d.bekle);
    const deleteSilent = async (path: string) => {
      try {
        await repeat(() => fs.sil(path));
      } catch {
        // kalan klasörü temizle() sonra siler
      }
    };
    try {
      await repeat(() => fs.sil(temporary));
      await this.d.npm.kur(PAKET, sdk, temporary);
    } catch (err) {
      await deleteSilent(temporary);
      return { hata: (err as Error).message, ortam: true };
    }
    if (!existsSync(join(temporary, "node_modules", ...PAKET.split("/"), EXE))) {
      await deleteSilent(temporary);
      return { hata: "claude.exe missing after install", ortam: false };
    }
    try {
      await repeat(() => fs.sil(target));
      await repeat(() => fs.tasi(temporary, target));
    } catch (err) {
      await deleteSilent(temporary);
      return { hata: (err as Error).message, ortam: true };
    }
    const path = exePath(this.d.kok, sdk);
    try {
      return { sdk, cli: await this.d.attempt(path), yol: path };
    } catch (err) {
      await deleteSilent(target);
      return { hata: (err as Error).message, ortam: false };
    }
  }

  /** Bekleyen sürüm etkin olur; eski etkin yedek, ondan öncekisi silinir. */
  private gec(d: VersionStatus, urgent: boolean): VersionStatus {
    const fresh = { ...d };
    const b = d.bekleyen!;
    delete fresh.bekleyen;
    const previous = pickVersion(d, badVersions(this.d.kok, this.now), this.packageRecord(d));
    if (d.yedek && d.yedek.sdk !== b.sdk) fresh.silinecek = [...fresh.silinecek, d.yedek.sdk];
    if (d.aktif && d.aktif.sdk !== b.sdk) fresh.yedek = d.aktif;
    else delete fresh.yedek;
    fresh.aktif = b;
    delete fresh.uyari;
    fresh.sonSonuc = `${b.cli} active (${hour(this.now)}); previous ${previous.cli}`;
    this.d.log.info({ sdk: b.sdk, onceki: previous.sdk }, "claude version activated");
    this.d.notify(
      `System: Claude Code ${b.cli} is now active for the team terminals (previous ${previous.cli} kept as backup). Open terminals keep running; newly opened ones use ${b.cli}.${urgent ? " The terminal with the version error reopens on the new version once it goes idle." : ""}`,
      urgent,
    );
    return fresh;
  }

  /** Etkin, yedek ve bekleyen dışındaki sürüm klasörleri (açık exe varsa sonraya kalır). */
  private temizle(d: VersionStatus): VersionStatus {
    const keep = new Set([d.aktif?.sdk, d.yedek?.sdk, d.bekleyen?.sdk].filter(Boolean));
    const candidates = new Set(d.silinecek);
    try {
      for (const f of readdirSync(this.d.kok, { withFileTypes: true }))
        if (f.isDirectory() && /^\d+\.\d+\.\d+/.test(f.name) && !f.name.endsWith(".kur"))
          candidates.add(f.name);
    } catch {
      // klasör yok
    }
    const remaining: string[] = [];
    for (const v of candidates) {
      if (keep.has(v)) continue;
      const path = join(this.d.kok, v);
      if (!existsSync(path)) continue;
      try {
        rmSync(path, { recursive: true });
        this.d.log.info({ sdk: v }, "old claude version deleted");
      } catch {
        remaining.push(v); // exe hâlâ açık bir terminalde
      }
    }
    return { ...d, silinecek: remaining };
  }
}

// ---------- ekip durum ----------

export function versionText(root: string | null, now = Date.now()): string {
  if (!root) return "Claude Code: no version folder";
  const d = readStatus(root);
  const e = activeVersion();
  const line = [
    `Claude Code: ${e.cli} (paket ${e.sdk}${e.yol === paketExe().yol ? ", package-lock" : ", otomatik"})`,
  ];
  if (d.yedek) line.push(`yedek ${d.yedek.cli}`);
  if (d.bekleyen) line.push(`pending ${d.bekleyen.cli} (when the team is idle)`);
  const marks = [...badMarks(root, now)];
  if (marks.length)
    line.push(
      `bad: ${marks.map(([sdk, b]) => `${cliEstimated(sdk)} (until ${hour(b)})`).join(", ")}`,
    );
  line.push(
    d.sonKontrol
      ? `last check ${hour(Date.parse(d.sonKontrol))} (${Math.round((now - Date.parse(d.sonKontrol)) / 3_600_000)} h ago): ${d.sonSonuc ?? "—"}`
      : "last check: none yet",
  );
  const terminals = Object.entries(readTerminalVersions(root));
  const different = terminals.filter(([, t]) => t.cli !== e.cli);
  const text = [line.join(" · ")];
  if (terminals.length)
    text.push(
      `    terminals: ${terminals.map(([r, t]) => `${roleLabel(r)} ${t.cli}`).join(", ")}${different.length ? " (those on an older version switch when reopened)" : ""}`,
    );
  return text.join("\n");
}
