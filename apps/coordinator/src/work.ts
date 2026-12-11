// Ajan başına git worktree ile izolasyon (Direktör kararı, 2026-09-27). Her ajan her depoda kendi
// worktree'sinde, `<rol>/<konu>` dalında çalışır; ana checkout her zaman temiz main kalır ve canlıya
// alma her an yapılabilir. Teslimde dal main üzerine yeniden kurulur, kontroller geçerse ana
// checkout'ta `git merge --ff-only` ile birleştirilir.
//
//   <kök>\.calisma\<rol>\<depo-adı>   (git dışı; yedeklemeye ve Teslimler taramasına girmez)
import { spawn, spawnSync } from "node:child_process";
import { placeResolve } from "@workspace/shared/yerlesim";
import { isLocked, isLockedPath, LOCK_REASON } from "@workspace/shared/core-lock";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { constants as osSabit, getPriority, setPriority } from "node:os";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { envBoth, envValue, roleIdentity } from "@workspace/shared";
import { configSlots, dequeue, enqueue, waitForSlotSync } from "@workspace/nazik/queue.mjs";
import {
  INCREMENTAL_MAX_FILE,
  WORKER_CRASHED,
  coreFiles,
  changedFiles,
  failingSummary,
  failingTests,
  writeFlakyToLog,
  readRecord,
  writeRecord,
  lastRecord,
  extractTestSummary,
  mergeTestSummary,
  collectTestSummary,
  testCountsText,
  type FailingTest,
  type CheckRecord,
  type TestSummary,
} from "./check-record";
import { affectedPackages, readPackages, type AffectedPackages } from "./affected/packages";
import { plainEnvironment } from "./plain-path";

export class WorkError extends Error {
  constructor(
    message: string,
    /** Çıkış kodu: 1 genel, 2 çakışma, 3 kontrol başarısız, 4 onaylı HEAD'den sonra onaysız commit. */
    readonly code = 1,
  ) {
    super(message);
  }
}

export interface CommandResult {
  ok: boolean;
  cikti: string;
}

export interface Environment {
  /** Çalışma alanı kökü (<kök>). */
  kok: string;
  /** Ajanın rolü (terminal ortamındaki WORKSPACE_ROLE). */
  rol?: string | undefined;
  log?: (line: string) => void;
  /** Kabuk komutu çalıştırır (kurulum ve kontroller); testlerde değiştirilir. */
  komut?: (command: string, cwd: string, ek?: Record<string, string>) => CommandResult;
  /**
   * Teslim kontrolleri makine genelindeki nazik ağır iş sırasına öncelikli girer (bekleyenlerin
   * önüne geçer, çalışan işi bekler). true → varsayılan sıra klasörü; string → bu klasör. CLI açar.
   */
  heavyOrder?: boolean | string;
}

const TOPIC = /^[a-z0-9][a-z0-9._-]{0,60}$/i;
const ROLE = /^[a-z0-9][a-z0-9_-]{0,30}$/i;
/** Nabız (kilit dosyasının mtime'ı) bu sıklıkla tazelenir; bu kadar eskiyse sahibi yok sayılır. */
export const PULSE_MS = 10_000;
export const PULSE_OLD_MS = 2 * 60_000;
/** Sırada bekleme üst sınırı: önde birkaç uzun teslim (test+derleme ~25 dk) olabilir. */
const LOCK_WAIT_MS = 45 * 60_000; // sıra bu kadar hiç ilerlemezse (önde takılan land) vazgeçilir
/** Sıra ilerlese de toplam bekleme üst sınırı (6 çalışanın land'i sırayla ~2,5 sa). */
export const LOCK_WAIT_TOTAL_MS = 3 * 60 * 60_000;

/**
 * Kilit beklemesinin bitiş anı: sıra ilerledikçe (öndeki land bitti, sıradaki öne geçti) bekleme
 * süresi yeniden başlar, ama toplam üst sınırı aşmaz. 2026-12-05: sabit 45 dk'da üç land arkadaki
 * land, sıra düzenli ilerlediği hâlde düşüyor ve elle yeniden denenmesi gerekiyordu.
 */
export function lockDeadline(s: {
  now: number;
  deadline: number;
  /** Öndeki land sayısı (kilidi tutan dahil): şimdi ve şimdiye dek görülen en az. */
  front: number;
  bestFront: number;
  waitMs: number;
  hardEnd: number;
}): number {
  const deadline = s.front < s.bestFront ? s.now + s.waitMs : s.deadline;
  return Math.min(deadline, s.hardEnd);
}
/** Teslim kontrolünün nazik ağır iş sırasında en çok bekleyeceği süre (sonra düşük öncelikle başlar). */
const HEAVY_ORDER_LATEST_MS = 20 * 60_000;

function deleteSilent(file: string) {
  try {
    unlinkSync(file);
  } catch {
    // başka süreç sildi
  }
}

/** 75000 → "1 min 15 s" (teslim adımlarının süresi günlükte görünsün). */
export function writeDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function shell(command: string, cwd: string, ek: Record<string, string> = {}): CommandResult {
  // PATH sadeleşir: uzun PATH'e npm .bin eklenince cmd komutları bulamıyor (plain-path.ts).
  const r = spawnSync(command, {
    windowsHide: true,
    cwd,
    shell: true,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...plainEnvironment(process.env), ...ek },
  });
  return { ok: r.status === 0, cikti: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function tryGit(cwd: string, args: string[]): { ok: boolean; out: string; err: string } {
  const r = spawnSync("git", args, {
    windowsHide: true,
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

function git(cwd: string, args: string[]): string {
  const r = tryGit(cwd, args);
  if (!r.ok) throw new WorkError(`git ${args.join(" ")}: ${r.err || r.out}`);
  return r.out;
}

const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

/** `<kök>\.worktrees` (eski düzende `.calisma`). */
export const workRoot = (root: string) => placeResolve(root, ".calisma");

/** Bir yoldaki deponun ana checkout'u (worktree içinden de bulunur). */
export function mainCheckout(path: string): string {
  const common = git(path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return dirname(resolve(common));
}

/** `sistem`, proje adı ya da yol → ana checkout. */
export function findRepo(root: string, repo: string): string {
  const candidates = isAbsolute(repo)
    ? [repo]
    : [
        resolve(repo),
        placeResolve(root, repo),
        join(root, repo),
        placeResolve(root, "projeler", repo),
      ];
  for (const a of candidates) {
    if (existsSync(a) && statSync(a).isDirectory() && tryGit(a, ["rev-parse"]).ok) {
      return mainCheckout(a);
    }
  }
  throw new WorkError(`Repository not found: ${repo} (give system, a project name or a path)`);
}

/** Ana dal: main, yoksa master, yoksa ana checkout'un dalı. */
export function mainBranch(mainDir: string): string {
  for (const d of ["main", "master"]) {
    if (tryGit(mainDir, ["rev-parse", "--verify", "--quiet", `refs/heads/${d}`]).ok) return d;
  }
  return git(mainDir, ["rev-parse", "--abbrev-ref", "HEAD"]);
}

function hasBranch(mainDir: string, branch: string): boolean {
  return tryGit(mainDir, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).ok;
}

/** İzlenen dosyalarda commit'lenmemiş değişiklik (izlenmeyenler dahil değil). */
function changes(path: string, untracked = true): string[] {
  const out = git(path, [
    "status",
    "--porcelain",
    untracked ? "--untracked-files=normal" : "--untracked-files=no",
  ]);
  return out ? out.split("\n").map((l) => l.trim()) : [];
}

function roleRequired(o: Environment): string {
  const role = o.rol?.trim();
  if (!role)
    throw new WorkError(
      "Unknown role: the WORKSPACE_ROLE environment variable or --role is required",
    );
  if (!ROLE.test(role)) throw new WorkError(`Invalid role: ${role}`);
  return role;
}

export const worktreePath = (root: string, role: string, mainDir: string) =>
  join(workRoot(root), role, basename(mainDir));

/**
 * Eski uzman rolün worktree yolu (`.calisma\mekanik\x`) geçişte yeni çalışanın klasörüne
 * (`.calisma\calisan4\x`) taşındıysa yeni yol; değilse olduğu gibi. Eski onay kartları için.
 */
export function movedWorktree(path: string): string {
  if (existsSync(path)) return path;
  const m = /^(.*[\\/]\.(?:calisma|worktrees)[\\/])([^\\/]+)([\\/].*)$/.exec(path);
  if (!m) return path;
  const fresh = `${m[1]}${roleIdentity(m[2]!)}${m[3]}`;
  return fresh !== path && existsSync(fresh) ? fresh : path;
}

/**
 * Bu rolün bu depo için git'e kayıtlı worktree'si. Yarıda kalmış bir kapatma klasörü git'ten
 * düşürüp diskte bırakabilir; o durumda worktree `<depo>-2`, `<depo>-3`… yolunda açılır.
 */
export function registeredWorktree(root: string, role: string, mainDir: string): string | null {
  const base = worktreePath(root, role, mainDir);
  const name = basename(base).toLowerCase();
  const matches = (y: string) => {
    const b = basename(y).toLowerCase();
    return b === name || (b.startsWith(`${name}-`) && /^\d+$/.test(b.slice(name.length + 1)));
  };
  const paths = tryGit(mainDir, ["worktree", "list", "--porcelain"])
    .out.split(/\r?\n/)
    .filter((l) => l.startsWith("worktree "))
    .map((l) => resolve(l.slice("worktree ".length)));
  return (
    paths.find((y) => same(dirname(y), dirname(base)) && matches(y) && !same(y, mainDir)) ?? null
  );
}

/** Taban yol boşsa o; değilse (kayıtsız kalıntı klasör) ilk boş `<taban>-N`. */
function emptyPath(base: string): string {
  if (!existsSync(base)) return base;
  for (let n = 2; ; n++) if (!existsSync(`${base}-${n}`)) return `${base}-${n}`;
}

// ── kalıntılar ─────────────────────────────────────────────────────────────────
// `worktree remove` kilitli bir dosyaya (çalışan sunucu, açık terminal) takılınca git kaydı düşer ama
// klasör kalır; her yeni `ac` yanına `<depo>-N` açıp node_modules'ü baştan kurardı (2026-10-10: 79
// klasörün ~68'i kalıntıydı, ~57 GB). Kalıntılar önce `_silinecek`e taşınır (anında), süpürücü siler.

export const deletableRoot = (root: string) => join(workRoot(root), "_silinecek");

/** Klasör git'e kayıtlı bir worktree (ya da tam depo) mu: `.git`in gösterdiği kayıt geri bu klasörü gösterir. */
export function isRegistered(path: string): boolean {
  const g = join(path, ".git");
  if (!existsSync(g)) return false;
  if (statSync(g).isDirectory()) return true; // tam depo: dokunma
  const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(g, "utf8"));
  if (!m) return false;
  const meta = resolve(path, m[1]!.trim());
  const back = join(meta, "gitdir");
  if (!existsSync(back)) return false;
  return same(dirname(resolve(meta, readFileSync(back, "utf8").trim())), path);
}

/** Klasörü `_silinecek` altına taşır (aynı diskte anında); yeni yolu, kilitliyse null döner. */
export function moveToDeletables(root: string, path: string): string | null {
  const targetRoot = deletableRoot(root);
  mkdirSync(targetRoot, { recursive: true });
  const target = join(targetRoot, `${basename(dirname(path))}-${basename(path)}-${Date.now()}`);
  try {
    renameSync(path, target);
    return target;
  } catch {
    return null;
  }
}

export interface SweepResult {
  deleted: string[];
  /** Silinemeyenler (kilitli dosya); sonraki turda yeniden denenir. */
  remaining: string[];
}

/**
 * `.calisma` altındaki kayıtsız klasörleri ve `_silinecek`i siler. Yeni açılan klasöre yarışmamak
 * için son `enAzYasMs` içinde değişmiş kayıtsız klasör atlanır. Asenkron: servisi bloklamaz.
 */
export async function sweepRemnants(
  root: string,
  option: { kuru?: boolean; minAgeMs?: number; log?: ((s: string) => void) | undefined } = {},
): Promise<SweepResult> {
  const minAge = option.minAgeMs ?? 30 * 60_000;
  const rootC = workRoot(root);
  const result: SweepResult = { deleted: [], remaining: [] };
  if (!existsSync(rootC)) return result;
  const candidates: string[] = [];
  for (const upper of readdirSync(rootC)) {
    const ud = join(rootC, upper);
    if (!statSync(ud).isDirectory()) continue;
    for (const name of readdirSync(ud)) {
      const path = join(ud, name);
      let st;
      try {
        st = statSync(path);
      } catch {
        continue;
      }
      if (!st.isDirectory()) continue;
      if (upper === "_silinecek") candidates.push(path);
      else if (!isRegistered(path) && Date.now() - st.mtimeMs >= minAge) candidates.push(path);
    }
  }
  for (const path of candidates) {
    if (option.kuru) {
      result.deleted.push(path);
      continue;
    }
    try {
      await rm(path, { recursive: true, force: true, maxRetries: 2, retryDelay: 500 });
      result.deleted.push(path);
      option.log?.(`Deleted: ${path}`);
    } catch (e) {
      result.remaining.push(path);
      option.log?.(`Could not delete (will retry later): ${path}: ${(e as Error).message}`);
    }
  }
  return result;
}

/** Kalıntının bağımlılık klasörlerini yeni worktree'ye taşır (aynı yollar); npm install'u kısaltır. */
function takeOverDependencies(old: string, fresh: string) {
  for (const d of [fresh, ...subPackages(fresh)]) {
    const source = join(old, relative(fresh, d), "node_modules");
    const target = join(d, "node_modules");
    if (!existsSync(source) || existsSync(target)) continue;
    try {
      renameSync(source, target);
    } catch {
      // kilitli: normal kurulum yapılır
    }
  }
}

// ── ac ─────────────────────────────────────────────────────────────────────────

export interface OpenResult {
  yol: string;
  dal: string;
  ana: string;
  yeni: boolean;
}

/** Worktree'yi main'den `<rol>/<konu>` dalıyla açar; açıksa o dala geçer. */
export function open(
  o: Environment,
  repo: string,
  topic: string,
  option: { kurulum?: boolean; alan?: string[] } = {},
): OpenResult {
  const role = roleRequired(o);
  if (!TOPIC.test(topic)) throw new WorkError(`Invalid topic: ${topic} (letters, digits, . _ -)`);
  const mainDir = findRepo(o.kok, repo);
  // Kullanıcı kurulumunda çekirdek kilitli (core-lock.mjs): sistem deposunda çalışma açılmaz.
  if (isLocked(o.kok) && isLockedPath(o.kok, mainDir)) {
    throw new WorkError(LOCK_REASON.replace(/<root>/g, o.kok));
  }
  const branch = `${role}/${topic}`;
  const main = mainBranch(mainDir);
  // Alan kilidi: başka bir çalışanın açık işiyle örtüşen klasör reddedilir (worktree açılmadan önce).
  if (option.alan?.length)
    saveField(o.kok, { rol: role, ana: mainDir, dal: branch, alanlar: option.alan });
  else releaseField(o.kok, (k) => k.rol === role && same(k.ana, mainDir));
  tryGit(mainDir, ["worktree", "prune"]);
  const base = worktreePath(o.kok, role, mainDir);
  const registered = registeredWorktree(o.kok, role, mainDir);
  // Taban yolda kalıntı varsa kenara çekilir; paketleri yeni worktree'ye devralınır.
  let remnant: string | null = null;
  if (!registered && existsSync(base) && !isRegistered(base)) {
    remnant = moveToDeletables(o.kok, base);
    if (remnant) o.log?.(`Leftover folder set aside: ${base}`);
  }
  const path = registered ?? emptyPath(base);
  if (!registered && path !== base) {
    o.log?.(
      `Warning: ${base} is not registered in git (leftover from an interrupted close); opening the worktree at ${path}. Tell the coordinator so the leftover folder can be deleted.`,
    );
  }

  let fresh = false;
  if (registered) {
    const current = git(path, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (current !== branch) {
      const dirty = changes(path);
      if (dirty.length) {
        throw new WorkError(
          `${path} is currently on branch ${current} and has uncommitted changes; commit them or land them first.`,
        );
      }
      git(path, hasBranch(mainDir, branch) ? ["switch", branch] : ["switch", "-c", branch, main]);
      o.log?.(`${path}: ${current} → ${branch}`);
      // Önceki iş main'e birleştiyse dalı silinir (-d birleşmemişi korur; onay bekleyen dal kalır).
      if (current !== main && current !== "HEAD") tryGit(mainDir, ["branch", "-d", current]);
    } else o.log?.(`${path} is already on branch ${branch}.`);
  } else {
    mkdirSync(dirname(path), { recursive: true });
    git(
      mainDir,
      hasBranch(mainDir, branch)
        ? ["worktree", "add", path, branch]
        : ["worktree", "add", "-b", branch, path, main],
    );
    fresh = true;
    o.log?.(`Worktree opened: ${path} (${branch}, from ${main})`);
    if (remnant) takeOverDependencies(remnant, path);
  }

  if (option.kurulum !== false) installDependencies(o, path);
  return { yol: path, dal: branch, ana: mainDir, yeni: fresh };
}

const NPM_SETUP = "npm install --prefer-offline --no-audit --no-fund";

/** Bağımlılığı olan, npm workspaces kapsamı dışındaki alt paketler (git'teki package.json'lar). */
export function subPackages(path: string): string[] {
  const rootPkg = join(path, "package.json");
  if (!existsSync(rootPkg)) return [];
  // workspaces varsa kök kurulumu alt paketleri de kurar.
  if ((JSON.parse(readFileSync(rootPkg, "utf8")) as { workspaces?: unknown }).workspaces) return [];
  const r = tryGit(path, ["ls-files", "-z", "--", "*package.json"]);
  if (!r.ok) return [];
  return r.out
    .split("\0")
    .filter((f) => f.endsWith("/package.json") && !f.split("/").includes("node_modules"))
    .map((f) => dirname(join(path, f)))
    .filter((d) => {
      try {
        const p = JSON.parse(readFileSync(join(d, "package.json"), "utf8")) as {
          dependencies?: object;
          devDependencies?: object;
        };
        return Object.keys({ ...p.dependencies, ...p.devDependencies }).length > 0;
      } catch {
        return false;
      }
    });
}

/**
 * Node projesi: bağımlılıklar worktree'ye ayrıca kurulur (paket bağlantıları bu kopyayı göstersin).
 * Kökte workspaces yoksa package.json içeren alt klasörlere (ör. video/, tiktok/) de kurulur; yoksa
 * typecheck/test teslimde düşer. Kök kurulumunun hatası durdurur, alt paketinki uyarıdır.
 */
export function installDependencies(o: Environment, path: string) {
  const run = o.komut ?? shell;
  if (existsSync(join(path, "package.json")) && setupRequired(path)) {
    o.log?.(`Installing dependencies (${NPM_SETUP})…`);
    const r = run(NPM_SETUP, path);
    if (!r.ok) throw new WorkError(`npm install failed:\n${r.cikti.slice(-2000)}`);
    stampLock(path);
  }
  for (const d of subPackages(path)) {
    if (!setupRequired(d)) continue;
    o.log?.(`Installing dependencies: ${d}`);
    const r = run(NPM_SETUP, d);
    if (!r.ok) o.log?.(`Warning: npm install failed in ${d}:\n${r.cikti.slice(-1000)}`);
    else stampLock(d);
  }
}

// Worktree işten işe yeniden kullanıldığı için node_modules dalın package-lock'una uymayabilir: son
// kurulumdaki kilit dosyasının özeti node_modules içinde tutulur, değişince yeniden kurulur.
const STAMP = ".calisma-kilit";

function lockSummary(d: string): string | null {
  const k = join(d, "package-lock.json");
  return existsSync(k) ? createHash("sha1").update(readFileSync(k)).digest("hex") : null;
}

function setupRequired(d: string): boolean {
  const nm = join(d, "node_modules");
  if (!existsSync(nm)) return true;
  const summary = lockSummary(d);
  if (!summary) return false;
  const stamp = join(nm, STAMP);
  // Damgasız eski kurulum: dokunma, bir sonraki kurulum damgalar.
  if (!existsSync(stamp)) return false;
  return readFileSync(stamp, "utf8").trim() !== summary;
}

function stampLock(d: string) {
  const summary = lockSummary(d);
  if (summary && existsSync(join(d, "node_modules")))
    writeFileSync(join(d, "node_modules", STAMP), summary);
}

// ── teslim ─────────────────────────────────────────────────────────────────────

/** Deponun kontrol komutları: `.calisma.json` → {"kontroller": [...]}; yoksa typecheck + test. */
/**
 * Nazik ağır iş sırasına öncelikli girer ve slot gelene kadar bekler; giriş dosyasını döner (çıkışta
 * siradanCik). Sıra kapalıysa (o.agirSira yok) null. Makinede aynı anda tek ağır iş (2026-10-29):
 * çalışan render/test bitince bekleyenlerden ilk teslim başlar. Saatlerce süren bir render onaylı
 * birleştirmeyi (onay işleyicisi 60 dk) düşürmesin: AGIR_SIRA_EN_GEC_MS dolarsa kontroller sırayı
 * beklemeden başlar; kontroller her durumda düşük öncelikte (BelowNormal) koşar.
 */
function enterHeavyQueue(
  o: Environment,
  label: string,
  info: { proje: string; rol?: string | undefined },
): { entry: string; arrived: boolean } | null {
  if (!o.heavyOrder || envValue("THROTTLE_DISABLED", "NAZIK_KAPALI") === "1") return null;
  // Zaten bir nazik slotunun altındaysak (ör. `nazik calistir -- calisma teslim`) yeniden girme.
  const upper = Number(envValue("THROTTLE_SLOT", "NAZIK_SLOT"));
  if (Number.isInteger(upper) && upper > 0 && upper !== process.pid && processLive(upper))
    return null;
  const dir = typeof o.heavyOrder === "string" ? o.heavyOrder : undefined;
  const entry = enqueue(
    {
      pid: process.pid,
      cmd: label,
      oncelik: 1,
      etiket: `teslim kontrolü: ${info.proje}`,
      proje: info.proje,
      ...(info.rol ? { rol: info.rol } : {}),
    },
    dir,
  );
  try {
    const arrived = waitForSlotSync(entry, {
      isAlive: (g) => processLive(g.pid),
      say: (m) => o.log?.(`Heavy-job queue: ${m}`),
      ...(dir ? { dir } : {}),
      slot: configSlots, // her yoklamada okunur: beklerken yükselen sınır hemen geçerli
      maxWaitMs: HEAVY_ORDER_LATEST_MS,
    });
    if (!arrived)
      o.log?.(
        `The heavy-job queue did not clear within ${Math.round(HEAVY_ORDER_LATEST_MS / 60_000)} min; the checks are starting at low priority.`,
      );
    return { entry, arrived };
  } catch (e) {
    dequeue(entry);
    throw e;
  }
}

/** Kendi önceliğimizi BelowNormal yapar; eskisini döner (yetki yoksa null). */
function lowerPriority(): number | null {
  try {
    const old = getPriority();
    setPriority(osSabit.priority.PRIORITY_BELOW_NORMAL);
    return old;
  } catch {
    return null;
  }
}

function restorePriority(old: number) {
  try {
    setPriority(old);
  } catch {
    // düşük öncelikte kalır; süreç zaten bitmek üzere
  }
}

export function checkCommands(path: string): string[] {
  const setting = join(path, ".calisma.json");
  if (existsSync(setting)) {
    const k = (JSON.parse(readFileSync(setting, "utf8")) as { kontroller?: unknown }).kontroller;
    if (Array.isArray(k)) return k.filter((x): x is string => typeof x === "string");
  }
  const pkg = join(path, "package.json");
  if (!existsSync(pkg)) return [];
  const scripts =
    (JSON.parse(readFileSync(pkg, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
  return [
    ...(scripts.typecheck ? ["npm run typecheck"] : []),
    ...(scripts.test ? ["npm test"] : []),
  ];
}

export function processLive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: süreç var ama sinyal izni yok → canlı say.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Kilidin sahibi hâlâ var mı. Dosya "<pid> <zaman>[ nabiz]". Ölü süreç → yok. "nabiz" yazan sahip
 * kilidi NABIZ_MS'de bir tazeler; NABIZ_ESKI_MS'dir tazelenmemişse süreç numarası başka bir programa
 * geçmiş (Windows numarayı yeniden verir) sayılır. Nabızsız (eski sürüm) canlı sahip asla devralınmaz.
 */
export function lockOwned(file: string, now = Date.now()): boolean {
  let content: string;
  let mtime: number;
  try {
    content = readFileSync(file, "utf8");
    mtime = statSync(file).mtimeMs;
  } catch {
    return false;
  }
  const [pid, , pulse] = content.trim().split(" ");
  // Yeni açılmış, içeriği henüz yazılmamış kilit: sahibi var say (yarış).
  if (!content.trim()) return now - mtime < 5_000;
  if (!processLive(Number(pid))) return false;
  return pulse !== "nabiz" || now - mtime < PULSE_OLD_MS;
}

// Teslim kontrolleri spawnSync ile ana süreci bloklar; nabzı ayrı küçük bir süreç atar. Sahip
// ölünce ya da kilit başkasına geçince kendiliğinden çıkar.
const PULSE_SCRIPT = `
const fs = require("fs");
const [dosya, sahip, ms] = process.argv.slice(1);
const canli = (p) => { try { process.kill(Number(p), 0); return true; } catch (e) { return e.code === "EPERM"; } };
setInterval(() => {
  try {
    if (!canli(sahip) || !fs.readFileSync(dosya, "utf8").startsWith(sahip + " ")) process.exit(0);
    const t = new Date(); fs.utimesSync(dosya, t, t);
  } catch { process.exit(0); }
}, Number(ms));
`;

function startPulse(file: string): () => void {
  try {
    const p = spawn(
      process.execPath,
      ["-e", PULSE_SCRIPT, file, String(process.pid), String(PULSE_MS)],
      {
        stdio: "ignore",
        windowsHide: true,
        detached: false,
      },
    );
    p.on("error", () => {});
    p.unref();
    return () => {
      try {
        p.kill();
      } catch {
        // zaten kapanmış
      }
    };
  } catch {
    return () => {};
  }
}

function sleep(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export interface LockOption {
  /** Sıra hiç ilerlemeden en çok bu kadar beklenir. */
  bekleMs?: number;
  /** Sıra ilerlese de toplam üst sınır (varsayılan LOCK_WAIT_TOTAL_MS). */
  toplamMs?: number;
  /** Sıra/bekleme bildirimi (CLI'da stderr). */
  bildir?: (line: string) => void;
}

/**
 * Aynı depoya aynı anda iki teslim olmasın (ortak .git içinde kilit dosyası + nabız). Sahibi ölmüş ya
 * da nabzı kesilmiş kilit hemen devralınır; canlı sahibin kilidi asla. Bekleyenler `calisma-sira/`
 * altındaki biletlerle geliş sırasına girer (onay birlestir ve onay isleyici dahil, hepsi teslim'den
 * geçer). Sıra ilerledikçe beklenir; `bekleMs` boyunca hiç ilerlemezse ya da `toplamMs` dolarsa hata.
 */
export function acquireLock(mainDir: string, option: LockOption | number = {}): () => void {
  const s = typeof option === "number" ? { bekleMs: option } : option;
  const waitMs = s.bekleMs ?? LOCK_WAIT_MS;
  const notify = s.bildir ?? ((x: string) => console.error(x));
  const common = resolve(git(mainDir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
  const file = join(common, "calisma.lock");
  const orderDir = join(common, "calisma-sira");
  mkdirSync(orderDir, { recursive: true });
  const ticket = join(orderDir, `${String(Date.now()).padStart(15, "0")}-${process.pid}`);
  writeFileSync(ticket, "");
  const deleteTicket = () => deleteSilent(ticket);
  process.once("exit", deleteTicket);
  const started = Date.now();
  // LAND_LOCK_WAIT_TOTAL_MS: süre sınırlı çağıran (onay işleyicisi, 60 dk) temiz hatayla vazgeçsin.
  const total = s.toplamMs ?? (Number(process.env.LAND_LOCK_WAIT_TOTAL_MS) || LOCK_WAIT_TOTAL_MS);
  const hardEnd = started + total;
  let son = Math.min(started + waitMs, hardEnd);
  let bestFront = Number.POSITIVE_INFINITY;
  let lastOrder = -1;
  try {
    for (;;) {
      const order = queued(orderDir).indexOf(basename(ticket));
      if (order <= 0) {
        const release = tryLock(file);
        if (release) return release;
      }
      const front = Math.max(order, 0) + 1; // kilidi tutan da önde
      const now = Date.now();
      if (bestFront !== Number.POSITIVE_INFINITY)
        son = lockDeadline({ now, deadline: son, front, bestFront, waitMs, hardEnd });
      bestFront = Math.min(bestFront, front);
      if (now >= son) break;
      if (front !== lastOrder) {
        notify(`Another land is in progress; ${front} land(s) ahead of you, waiting in the queue…`);
        lastOrder = front;
      }
      sleep(Math.min(1000, waitMs));
    }
  } finally {
    deleteTicket();
    process.removeListener("exit", deleteTicket);
  }
  const waited = Math.max(1, Math.round((Date.now() - started) / 60_000));
  throw new WorkError(
    Date.now() >= hardEnd
      ? `Another land is in progress in this repository; waited ${waited} min in the queue (upper limit), try again shortly.`
      : `Another land is in progress in this repository; the queue did not advance in ${Math.max(1, Math.round(waitMs / 60_000))} min, try again shortly.`,
  );
}

/** Geçerli biletler geliş sırasıyla; sahibi ölmüş bilet silinir. */
function queued(orderDir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(orderDir).sort();
  } catch {
    return [];
  }
  return names.filter((name) => {
    if (processLive(Number(name.split("-")[1]))) return true;
    deleteSilent(join(orderDir, name));
    return false;
  });
}

function tryLock(file: string): (() => void) | null {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, "wx");
      writeSync(fd, `${process.pid} ${new Date().toISOString()} nabiz`);
      closeSync(fd);
      const stop = startPulse(file);
      return () => {
        stop();
        try {
          if (readFileSync(file, "utf8").startsWith(`${process.pid} `)) unlinkSync(file);
        } catch {
          // zaten silinmiş
        }
      };
    } catch {
      if (existsSync(file) && !lockOwned(file)) {
        deleteSilent(file);
        continue;
      }
      break;
    }
  }
  return null;
}

/** Onaylı HEAD'den sonra eklenmiş commit'ler denetlenince fırlar (çıkış 4); liste kartta gösterilir. */
export const UNAPPROVED_CODE = 4;

/**
 * Onaylı commit'ten sonra dala eklenen commit'ler ("%h %s", yeniden eskiye). Dal o arada main üzerine
 * yeniden kurulmuş olabilir: aynı değişikliği taşıyan (patch-id eşit) commit'ler ve main'den gelenler sayılmaz.
 * Onaylı commit bilinmiyorsa (silinmiş/bozuk) hata fırlar: güvenli taraf, birleştirme yapılmaz.
 */
export function unapprovedCommits(
  path: string,
  approved: string,
  main = mainBranch(mainCheckout(path)),
  end = "HEAD",
): string[] {
  if (!tryGit(path, ["cat-file", "-e", `${approved}^{commit}`]).ok) {
    throw new WorkError(`Approved commit not found: ${approved}`, UNAPPROVED_CODE);
  }
  return git(path, [
    "log",
    "--format=%h %s",
    "--cherry-pick",
    "--right-only",
    "--no-merges",
    `${approved}...${end}`,
    "--not",
    main,
  ])
    .split("\n")
    .filter(Boolean);
}

/**
 * Commit'in (ya da dalın) main'de olmayan değişiklikleri ("%h %s"). Yeniden kurulup birleşen commit'ler
 * (patch-id eşit) sayılmaz; boş liste = tamamı main'de. Onaylı birleştirmenin son denetimi.
 */
export function outsideMain(
  path: string,
  end: string,
  main = mainBranch(mainCheckout(path)),
): string[] {
  if (!tryGit(path, ["cat-file", "-e", `${end}^{commit}`]).ok) {
    throw new WorkError(`Commit not found: ${end}`);
  }
  return git(path, [
    "log",
    "--format=%h %s",
    "--cherry-pick",
    "--left-only",
    "--no-merges",
    `${end}...${main}`,
  ])
    .split("\n")
    .filter(Boolean);
}

/**
 * Ekip kayıt dosyalarına (kararlar.md, notlar.md) herkes sona satır ekler; iki teslim aynı yere
 * eklediğinde her seferinde çakışıyordu (#40). Bu dosyalar birleşimle (union: iki tarafın satırları da
 * kalır) birleşir. Ayar deponun ortak `info/attributes` dosyasına yazılır: tüm worktree'lerde geçer,
 * depoya commit gerektirmez.
 */
export const MERGE_FILES = ["decisions.md", "notes.md", "kararlar.md", "notlar.md"];

export function mergeAttributes(mainDir: string) {
  const file = join(
    resolve(git(mainDir, ["rev-parse", "--path-format=absolute", "--git-common-dir"])),
    "info",
    "attributes",
  );
  const current = existsSync(file) ? readFileSync(file, "utf8") : "";
  const lines = current.split(/\r?\n/);
  const missing = MERGE_FILES.map((d) => `${d} merge=union`).filter((s) => !lines.includes(s));
  if (!missing.length) return;
  mkdirSync(dirname(file), { recursive: true });
  const ek = (current && !current.endsWith("\n") ? "\n" : "") + missing.join("\n") + "\n";
  writeFileSync(file, current + ek);
}

/** Dalın git'e kayıtlı hangi worktree'de açık olduğu (yoksa null). */
export function branchWorktree(mainDir: string, branch: string): string | null {
  let path: string | null = null;
  for (const l of tryGit(mainDir, ["worktree", "list", "--porcelain"]).out.split(/\r?\n/)) {
    if (l.startsWith("worktree ")) path = resolve(l.slice("worktree ".length));
    else if (l === `branch refs/heads/${branch}` && path) return path;
  }
  return null;
}

// ── kontroller ────────────────────────────────────────────────────────────────

export interface CheckResult {
  /**
   * yok: kontrol komutu yok ya da kapalı; onceden: bu commit kontrollerden zaten geçmiş (yeniden
   * koşmadı); artimli: önceki kayıttan beri değişenlerle ilgili testler; tam: bütün kontroller.
   */
  tur: "yok" | "onceden" | "artimli" | "tam";
  /** İlk denemede düşüp yeniden denemede geçen testler (dosya > ad). */
  kararsiz: string[];
  sureMs: number;
  /** tur "onceden"/"artimli" iken dayanılan kayıt. */
  kayit?: CheckRecord;
  /**
   * Test komutlarının vitest özeti (tam/artimli: bu koşu; onceden: kayıttaki). null: özet
   * bulunamadı; yok: test komutu koşmadı.
   */
  test?: TestSummary | null;
}

/** Dalı main üzerine yeniden kurar; çakışmada eski hâline döner ve çakışan dosyaları söyler (çıkış 2). */
function rebuild(path: string, branch: string, main: string) {
  const rb = tryGit(path, ["rebase", main]);
  if (rb.ok) return;
  const conflicting = tryGit(path, ["diff", "--name-only", "--diff-filter=U"]).out;
  tryGit(path, ["rebase", "--abort"]);
  throw new WorkError(
    [
      `Conflict: ${branch} conflicts with ${main}. The worktree was restored to its previous state.`,
      conflicting ? `Conflicting files:\n${conflicting}` : rb.err,
      `To resolve (inside ${path}): git rebase ${main} → fix the files → git add → git rebase --continue → work land`,
    ].join("\n"),
    2,
  );
}

const FULL_TEST = /^npm test$/;

interface TestRun extends CommandResult {
  kararsiz: string[];
  /** Başarısızlıkta düşen testler (yeniden denemede de düşenler). */
  dusen: FailingTest[];
  /** Test komutuysa vitest özeti (yeniden deneme birleşmiş; null: bulunamadı); değilse yok. */
  ozet?: TestSummary | null;
}

/**
 * Test komutu (npm test …) düşerse bir kez yeniden dener: düşen test dosyaları yalnız onlarla, vitest
 * işçisi çöktüyse aynı komutla. İkinci denemede geçerse geçmiş sayılır, ilk düşenler "kararsız" döner.
 * Test dışı komutlar ve test adı çıkmayan hatalar (derleme, yapılandırma) yeniden denenmez.
 */
function runTested(
  o: Environment,
  command: string,
  path: string,
  ek: Record<string, string>,
): TestRun {
  const run = o.komut ?? shell;
  const r = run(command, path, ek);
  if (!/^npm test\b/.test(command)) return { ...r, kararsiz: [], dusen: [] };
  const summary = extractTestSummary(r.cikti);
  if (r.ok) return { ...r, kararsiz: [], dusen: [], ozet: summary };
  const failing = failingTests(r.cikti);
  const crashed = WORKER_CRASHED.test(r.cikti);
  if (!failing.length && !crashed) return { ...r, kararsiz: [], dusen: failing, ozet: summary };
  const files = [...new Set(failing.map((d) => d.dosya))];
  const repeat = crashed ? command : `npm test -- ${files.join(" ")}`;
  o.log?.(
    crashed
      ? "  The Vitest worker crashed; retrying the same command once."
      : `  ${failing.length} test(s) failed; retrying only these files once: ${files.join(", ")}`,
  );
  const r2 = run(repeat, path, ek);
  if (r2.ok) {
    const flaky = [...failing.map((d) => d.ad), ...(crashed ? ["(vitest worker crashed)"] : [])];
    o.log?.(`  Passed on retry; flaky: ${flaky.join(" · ")}`);
    return {
      ok: true,
      cikti: r2.cikti,
      kararsiz: flaky,
      dusen: [],
      ozet: mergeTestSummary(summary, extractTestSummary(r2.cikti), crashed, failing.length),
    };
  }
  const failing2 = failingTests(r2.cikti);
  return {
    ok: false,
    cikti: `${r.cikti.slice(-1500)}\n── retry (${repeat}) ──\n${r2.cikti.slice(-1500)}`,
    kararsiz: [],
    dusen: failing2.length ? failing2 : failing,
  };
}

/** Kontrol hatasında düşen testlerin başlığı (onay işleyicisi bu bloğu kesmeden öne alır). */
export const FAILING_TITLE = "Failing tests";
/** Kararsız test satırının öneki (onay işleyicisi karta taşır). */
export const FLAKY_PREFIX = "Flaky test (passed on retry): ";

/**
 * Kontrolleri kurulan uç (main üzerine kurulmuş dal) için koşar ve geçerse kaydeder:
 *  - bu commit daha önce aynı komutlarla geçtiyse (kart açılırken) hiçbiri koşmaz;
 *  - dalın önceki bir kaydı varsa ve aradan beri değişen dosyalar çekirdek değilse tam test yerine
 *    yalnız o dosyaları etkileyen testler (vitest --changed <kayıt>); diğer kontroller (typecheck,
 *    derleme) tam koşar;
 *  - yoksa bütün kontroller.
 * Geçmezse CalismaHatasi (çıkış 3); çıktının sonunda düşen test adları ve ilk hata satırları.
 */
export function runChecks(
  o: Environment,
  path: string,
  b: { ana: string; dal: string; main: string; built: string },
): CheckResult {
  const bas = Date.now();
  const commands = checkCommands(path);
  if (!commands.length) return { tur: "yok", kararsiz: [], sureMs: 0 };
  const sameCommand = (k: CheckRecord) =>
    k.komutlar.length === commands.length && k.komutlar.every((c, i) => c === commands[i]);
  const previous = readRecord(path, b.built);
  if (previous && sameCommand(previous)) {
    o.log?.(
      `Checks were not re-run: ${b.built.slice(0, 7)} had passed on ${b.main} ${previous.main.slice(0, 7)} at ${previous.zaman} (${previous.komutlar.join(", ")}).`,
    );
    return {
      tur: "onceden",
      kararsiz: [],
      sureMs: Date.now() - bas,
      kayit: previous,
      ...(previous.test !== undefined ? { test: previous.test } : {}),
    };
  }

  // Artımlı (2026-12-02: kayıt yoksa da): taban dalın son kaydı, yoksa main. Aradan beri değişen
  // dosyalar çekirdek değilse yalnız onları etkileyen testler (vitest --changed), etkilenen paketlerin
  // typecheck'i ve etkilenen uygulamanın derlemesi koşar. Tam takım günde bir kez (gunluk-tam-test.ts).
  let base: { commit: string; kayit: CheckRecord | null; affected: AffectedPackages } | null = null;
  if (commands.some((k) => FULL_TEST.test(k))) {
    const son = lastRecord(path, b.dal, commands);
    const baseCommit = son?.commit ?? tryGit(b.ana, ["rev-parse", b.main]).out;
    const changed = baseCommit ? changedFiles(path, baseCommit, b.built) : null;
    if (changed) {
      const core = coreFiles(path, changed, baseCommit, b.built);
      if (core.length) {
        o.log?.(
          `A core file changed (${core.slice(0, 5).join(", ")}); the full test run will be used.`,
        );
      } else if (changed.length > INCREMENTAL_MAX_FILE) {
        o.log?.(`${changed.length} files changed; the full test run will be used.`);
      } else {
        const affected = affectedPackages(changed, readPackages(path));
        base = { commit: baseCommit, kayit: son, affected: affected };
        const from = son ? `the last check (${son.commit.slice(0, 7)})` : b.main;
        o.log?.(
          `${changed.length} files changed since ${from}; only the affected ones will run (packages: ${affected.packages.join(", ") || "none"}).`,
        );
      }
    }
  }

  // Dala yeni alt paket eklenmiş olabilir (ör. tiktok/); kontrollerden önce kurulur.
  installDependencies(o, path);
  // Kontroller (typecheck + test) tek ağır iş: sıraya bir kez girilir, hepsi bitince çıkılır.
  const order = enterHeavyQueue(o, `work land: ${basename(b.ana)} ${b.dal}`, {
    proje: basename(b.ana),
    rol: envValue("WORKSPACE_ROLE", "WORKSPACE_ROL") || b.dal.split("/")[0] || undefined,
  });
  // Sıra 20 dk'da açılmadıysa kontroller (ve Windows'ta onları devralan alt süreçler) düşük öncelikte
  // koşar (2026-10-29 kararı). Slot alındıysa olağan öncelik: BelowNormal'da ajanların Normal öncelikli
  // işi testleri aç bırakıyor, gerçek git/süreç testleri 60 sn sınırını aşıp land'de kararsız
  // düşüyordu (2026-12-05: aynı test yük altında BelowNormal 143 sn, Normal 43 sn).
  const oldPriority = order && !order.arrived ? lowerPriority() : null;
  const flaky: string[] = [];
  // undefined: test komutu koşmadı; null: koştu ama özeti bulunamadı.
  let test: TestSummary | null | undefined;
  try {
    for (const k of commands) {
      const command = base ? incrementalCommand(path, k, base.commit, base.affected) : k;
      if (command === null) {
        o.log?.(`Check skipped (no affected package): ${k}`);
        continue;
      }
      o.log?.(`Check: ${command}`);
      const t0 = Date.now();
      const r = runTested(o, command, path, {
        ...envBoth("LAND_CHECK", "TESLIM_KONTROLU", "1"),
        // içteki `nazik calistir` slotu bizden devralır, sıraya yeniden girmez
        ...(order ? envBoth("THROTTLE_SLOT", "NAZIK_SLOT", String(process.pid)) : {}),
      });
      o.log?.(`  ${r.ok ? "passed" : "failed"} (${writeDuration(Date.now() - t0)})`);
      flaky.push(...r.kararsiz);
      if (r.ozet !== undefined) test = collectTestSummary(test, r.ozet);
      if (!r.ok) {
        const summary = r.dusen.length
          ? `\n\n${FAILING_TITLE} (${r.dusen.length}, also failed on retry):\n${failingSummary(r.dusen)}`
          : "";
        throw new WorkError(
          `Check failed (${command}); nothing was merged:\n${r.cikti.slice(-3000)}${summary}`,
          3,
        );
      }
    }
  } finally {
    if (order) dequeue(order.entry);
    if (oldPriority !== null) restorePriority(oldPriority);
  }
  const tur = base ? "artimli" : "tam";
  const durationMs = Date.now() - bas;
  try {
    writeRecord(path, {
      commit: b.built,
      main: git(b.ana, ["rev-parse", b.main]),
      dal: b.dal,
      komutlar: commands,
      tur,
      zaman: new Date().toISOString(),
      sureMs: durationMs,
      kararsiz: flaky,
      ...(test !== undefined ? { test } : {}),
    });
  } catch (e) {
    o.log?.(
      `Warning: could not write the check record (${e instanceof Error ? e.message : String(e)}).`,
    );
  }
  if (flaky.length) {
    writeFlakyToLog(o.kok, {
      depo: basename(b.ana),
      dal: b.dal,
      commit: b.built,
      tests: flaky,
    });
  }
  return {
    tur,
    kararsiz: flaky,
    sureMs: durationMs,
    ...(base?.kayit ? { kayit: base.kayit } : {}),
    ...(test !== undefined ? { test } : {}),
  };
}

const TYPECHECK = /^npm run typecheck$/;
const BUILD = /^npm run build:([\w-]+)$/;

/**
 * Artımlı teslimde komutun daraltılmış hâli; null → atla.
 *  - npm test → yalnız tabandan beri değişenleri etkileyen testler; kök test betiği var ama
 *    vitest değilse (ör. node --test zinciri) `--changed` süzgeç sanılır → tam test;
 *  - npm run typecheck → yalnız etkilenen paketler (kök betiği paket süzgeci tanıyorsa);
 *  - npm run build:<ad> → apps/<ad> etkilenmediyse atlanır;
 *  - diğerleri olduğu gibi.
 */
export function incrementalCommand(
  path: string,
  command: string,
  base: string,
  affected: AffectedPackages,
): string | null {
  if (FULL_TEST.test(command)) {
    const script = rootScript(path, "test");
    return script === undefined || /\bvitest\b|test-slot|test-yuvasi/.test(script)
      ? `${command} -- --changed ${base}`
      : command;
  }
  if (TYPECHECK.test(command)) {
    const script = rootScript(path, "typecheck");
    if (!script?.includes("typecheck-parallel") && !script?.includes("typecheck-paralel"))
      return command;
    return affected.typecheckable.length
      ? `${command} -- ${affected.typecheckable.join(" ")}`
      : null;
  }
  const d = BUILD.exec(command);
  if (d && existsSync(join(path, "apps", d[1]!, "package.json")))
    return affected.packages.includes(`apps/${d[1]}`) ? command : null;
  return command;
}

function rootScript(path: string, name: string): string | undefined {
  try {
    const j = JSON.parse(readFileSync(join(path, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
    };
    return j.scripts?.[name];
  } catch {
    return undefined;
  }
}

function writeCheckSummary(o: Environment, k: CheckResult) {
  const tur = {
    yok: "no checks",
    onceden: "had already passed, not re-run",
    artimli: "related tests only",
    tam: "full checks",
  }[k.tur];
  o.log?.(`Checks: ${tur} (${writeDuration(k.sureMs)}).`);
  const test = testLine(k);
  if (test) o.log?.(test);
  for (const t of k.kararsiz) o.log?.(`${FLAKY_PREFIX}${t}`);
}

/**
 * Teslim çıktısının test satırı: "Tam test: 1234 geçti · 0 düştü · 3 kararsız". Artımlı koşuda ve
 * önceki kayda dayanan teslimde tür yazılır (sayı tam takımın ya da bu koşunun değildir).
 * Test komutu koşmadıysa null.
 */
export function testLine(k: CheckResult): string | null {
  if (k.tur === "yok") return null;
  if (k.tur === "onceden") {
    if (!k.kayit) return null;
    const tur = k.kayit.tur === "tam" ? "full" : "incremental";
    return `Tests (from the earlier record, ${tur}, ${k.kayit.commit.slice(0, 7)}): ${testCountsText(k.test)}`;
  }
  if (k.test === undefined) return null;
  const number = testCountsText(k.test);
  return k.tur === "tam"
    ? `Full tests: ${number}`
    : `Tests (incremental, related tests only): ${number}`;
}

export interface PrecheckResult {
  dal: string;
  main: string;
  /** Kontrollerin geçtiği main commit'i ve dal ucu (kart bunları kaydeder). */
  mainCommit: string;
  commit: string;
  kontrol: CheckResult;
}

/**
 * Onay kartı açılırken: dalı güncel main üzerine kurar, kontrolleri koşar ve geçtiği commit'i kaydeder.
 * Onay geldiğinde main ve dal değişmemişse birleşme kontrolsüz (kayıttan) olur. Ana checkout'a dokunmaz.
 */
export function precheck(o: Environment, cwd: string): PrecheckResult {
  const path = resolve(git(cwd, ["rev-parse", "--show-toplevel"]));
  const mainDir = mainCheckout(path);
  if (same(path, mainDir)) {
    throw new WorkError(
      "The pre-check is not run in the main checkout; run it in your own worktree.",
    );
  }
  const branch = git(path, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const main = mainBranch(mainDir);
  if (branch === "HEAD")
    throw new WorkError("The worktree is not on a branch (a rebase may be half done).");
  if (branch === main)
    throw new WorkError(`The worktree is on branch ${main}; work on your own branch.`);
  const dirty = changes(path);
  if (dirty.length) {
    throw new WorkError(`There are uncommitted changes; commit them first:\n${dirty.join("\n")}`);
  }
  o.log?.(`Rebasing ${branch} onto ${main} (pre-check)…`);
  rebuild(path, branch, main);
  const built = git(path, ["rev-parse", "HEAD"]);
  const mainCommit = git(path, ["rev-parse", main]);
  if (!git(path, ["log", "--format=%h", `${main}..HEAD`])) {
    // Birleştirilecek bir şey yok (ör. yalnız önizleme kartı); kart açılır, teslim de "commit yok" der.
    o.log?.(`Pre-check: branch ${branch} has no commits that are not in ${main}; no checks ran.`);
    return {
      dal: branch,
      main,
      mainCommit,
      commit: built,
      kontrol: { tur: "yok", kararsiz: [], sureMs: 0 },
    };
  }
  const check = runChecks(o, path, { ana: mainDir, dal: branch, main, built: built });
  writeCheckSummary(o, check);
  return { dal: branch, main, mainCommit, commit: built, kontrol: check };
}

export interface SubmitResult {
  dal: string;
  main: string;
  commits: string[];
  merged: boolean;
  /** Kontrollerin nasıl koştuğu ve kararsız çıkan testler. */
  kontrol: CheckResult;
}

/**
 * Worktree'deki dalı teslim eder: temiz mi → main üzerine yeniden kur (çakışmada durur, ajan
 * kendi worktree'sinde çözer) → kontroller → ana checkout'ta ff-only birleştirme.
 */
/**
 * onayli: onay kartındaki HEAD; verilirse ondan sonra eklenen commit varken birleştirme yapılmaz.
 * dal: teslim edilecek dal (onay kartının kayıtlı dalı). Worktree o an başka daldaysa (uzman yeni işe
 * geçmiş) o dal açık olduğu worktree'de, hiçbirinde açık değilse geçici bir worktree'de teslim edilir;
 * uzmanın worktree'sine dokunulmaz (#42: kartın değil, o an açık dalın teslim edilmesi).
 */
export function submit(
  o: Environment,
  cwd: string,
  option: { kontrol?: boolean; onayli?: string; dal?: string; lockWaitMs?: number } = {},
): SubmitResult {
  const { dal: requested, ...remaining } = option;
  if (requested) {
    const main0 = mainCheckout(cwd);
    if (!hasBranch(main0, requested)) throw new WorkError(`Branch not found: ${requested}`);
    const isOpen = branchWorktree(main0, requested);
    if (isOpen && same(isOpen, main0)) {
      throw new WorkError(`${requested} is open in the main checkout; tell the coordinator.`);
    }
    if (isOpen) return submit(o, isOpen, remaining);
    const temporary = emptyPath(
      join(
        workRoot(o.kok),
        "_teslim",
        `${basename(main0)}-${requested.replace(/[^a-z0-9._-]+/gi, "-")}`,
      ),
    );
    mkdirSync(dirname(temporary), { recursive: true });
    git(main0, ["worktree", "add", temporary, requested]);
    o.log?.(`${requested} is not open in any worktree; temporary worktree: ${temporary}`);
    try {
      return submit(o, temporary, remaining);
    } finally {
      tryGit(main0, ["worktree", "remove", "--force", temporary]);
      tryGit(main0, ["worktree", "prune"]);
    }
  }
  const path = resolve(git(cwd, ["rev-parse", "--show-toplevel"]));
  const mainDir = mainCheckout(path);
  if (same(path, mainDir)) {
    throw new WorkError(
      "Landing is not done from the main checkout; first open your own worktree with `work open <repo> <topic>`.",
    );
  }
  const branch = git(path, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const main = mainBranch(mainDir);
  if (branch === "HEAD")
    throw new WorkError("The worktree is not on a branch (a rebase may be half done).");
  if (branch === main)
    throw new WorkError(`The worktree is on branch ${main}; work on your own branch.`);
  const dirty = changes(path);
  if (dirty.length) {
    throw new WorkError(`There are uncommitted changes; commit them first:\n${dirty.join("\n")}`);
  }

  const release = acquireLock(mainDir, {
    ...(option.lockWaitMs !== undefined ? { bekleMs: option.lockWaitMs } : {}),
    ...(o.log ? { bildir: o.log } : {}),
  });
  try {
    const mainBranch = git(mainDir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (mainBranch !== main) {
      throw new WorkError(
        `The main checkout is not on branch ${main} (${mainBranch}); tell the coordinator.`,
      );
    }
    const mainDirty = changes(mainDir, false);
    if (mainDirty.length) {
      throw new WorkError(
        `The main checkout is not clean (${mainDir}); nothing was merged, tell the coordinator:\n${mainDirty.join("\n")}`,
      );
    }

    const onaysizMi = () => {
      if (!option.onayli) return;
      const fresh = unapprovedCommits(path, option.onayli, main);
      if (fresh.length) {
        throw new WorkError(
          `${fresh.length} unapproved commit(s) found after the approved commit (${option.onayli.slice(0, 7)}); nothing was merged:\n${fresh.join("\n")}`,
          UNAPPROVED_CODE,
        );
      }
    };
    onaysizMi();
    mergeAttributes(mainDir);

    // main kilit dışından ilerleyebilir (canlı güncellemenin geri alma commit'i gibi): ff olmazsa bir kez
    // daha yeniden kurulup denetlenir.
    let commits: string[] = [];
    let check: CheckResult = { tur: "yok", kararsiz: [], sureMs: 0 };
    for (let attempt = 1; ; attempt++) {
      o.log?.(`Rebasing ${branch} onto ${main}…`);
      rebuild(path, branch, main);
      // Yeniden kurulmuş uç: kontroller bu commit'i denetler, birleşen de yalnız bu olur.
      const built = git(path, ["rev-parse", "HEAD"]);

      commits = git(path, ["log", "--format=%h %s", `${main}..HEAD`])
        .split("\n")
        .filter(Boolean);
      if (commits.length === 0) {
        o.log?.(`No commits to land; ${branch} is already the same as ${main}.`);
        return { dal: branch, main, commits: commits, merged: false, kontrol: check };
      }

      if (option.kontrol !== false) {
        check = runChecks(o, path, { ana: mainDir, dal: branch, main, built: built });
      }

      // Kontroller sürerken dala commit eklendiyse denetlenmemiş içerik birleşmez. (Yeniden kurulan
      // commit'leri onaylı uçla patch-id üzerinden karşılaştırmak, çevresi değişen satırlarda yanlış
      // "onaysız" sonucu verir; onaylı içerik kontrolü yeniden kurmadan önce yapıldı.)
      const fresh = git(path, ["log", "--format=%h %s", `${built}..HEAD`])
        .split("\n")
        .filter(Boolean);
      if (fresh.length) {
        throw new WorkError(
          `${fresh.length} commit(s) were added to the branch while the checks ran${option.onayli ? " (unapproved commits present)" : ""}; nothing was merged:\n${fresh.join("\n")}`,
          option.onayli ? UNAPPROVED_CODE : 1,
        );
      }
      const mg = tryGit(mainDir, ["merge", "--ff-only", built]);
      if (mg.ok) break;
      if (attempt >= 2) {
        throw new WorkError(
          `${main} advanced in the meantime; nothing was merged. Run work land again.\n${mg.err}`,
        );
      }
      o.log?.(`${main} advanced in the meantime; retrying.`);
    }
    o.log?.(
      `${commits.length} commit(s) merged into ${main} (${git(mainDir, ["rev-parse", "--short", "HEAD"])}).`,
    );
    releaseField(o.kok, (k) => k.dal === branch && same(k.ana, mainDir));
    writeCheckSummary(o, check);
    return { dal: branch, main, commits: commits, merged: true, kontrol: check };
  } finally {
    release();
  }
}

// ── durum ve kapat ─────────────────────────────────────────────────────────────

export interface WorktreeStatus {
  rol: string;
  depo: string;
  yol: string;
  dal: string;
  /** main'de olmayan commit sayısı. */
  ileride: number;
  /** dalda olmayan main commit'leri. */
  behind: number;
  degisik: number;
}

export function status(o: Environment, option: { hepsi?: boolean } = {}): WorktreeStatus[] {
  const root = workRoot(o.kok);
  if (!existsSync(root)) return [];
  const roles = option.hepsi || !o.rol ? readdirSync(root) : [o.rol];
  const out: WorktreeStatus[] = [];
  for (const role of roles) {
    const rd = join(root, role);
    if (!existsSync(rd) || !statSync(rd).isDirectory()) continue;
    for (const repo of readdirSync(rd)) {
      const path = join(rd, repo);
      if (!existsSync(join(path, ".git"))) continue;
      const g = tryGit(path, ["rev-parse", "--abbrev-ref", "HEAD"]);
      if (!g.ok) continue;
      const main = mainBranch(mainCheckout(path));
      const say = (interval: string) =>
        Number(tryGit(path, ["rev-list", "--count", interval]).out || 0);
      out.push({
        rol: role,
        depo: repo,
        yol: path,
        dal: g.out,
        ileride: say(`${main}..HEAD`),
        behind: say(`HEAD..${main}`),
        degisik: changes(path).length,
      });
    }
  }
  return out;
}

/** Worktree'yi kaldırır; birleştirilmemiş commit ya da değişiklik varsa --zorla ister. */
export function close(o: Environment, repo: string, option: { zorla?: boolean } = {}): string {
  const role = roleRequired(o);
  const mainDir = findRepo(o.kok, repo);
  tryGit(mainDir, ["worktree", "prune"]);
  const path = registeredWorktree(o.kok, role, mainDir);
  if (!path) throw new WorkError(`No open worktree: ${worktreePath(o.kok, role, mainDir)}`);
  if (
    same(process.cwd(), path) ||
    resolve(process.cwd())
      .toLowerCase()
      .startsWith(resolve(path).toLowerCase() + "\\")
  ) {
    throw new WorkError("Cannot close the worktree while inside it; first move to another folder.");
  }
  const branch = git(path, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const main = mainBranch(mainDir);
  const ahead = Number(tryGit(path, ["rev-list", "--count", `${main}..HEAD`]).out || 0);
  const dirty = changes(path);
  if (!option.zorla && (ahead > 0 || dirty.length > 0)) {
    throw new WorkError(
      `${branch}: ${ahead} unmerged commit(s), ${dirty.length} change(s). Land first or use --force.`,
    );
  }
  releaseField(o.kok, (k) => k.rol === role && same(k.ana, mainDir));
  const rm = tryGit(mainDir, ["worktree", "remove", ...(option.zorla ? ["--force"] : []), path]);
  if (branch !== main && branch !== "HEAD")
    tryGit(mainDir, ["branch", option.zorla ? "-D" : "-d", branch]);
  // Kilitli dosya yüzünden silme yarıda kalırsa git kaydı düşer ama klasör kalır; sonraki `ac`
  // yeni bir yol seçer. Kullanıcıya bildir.
  if (!rm.ok || existsSync(path)) {
    tryGit(mainDir, ["worktree", "prune"]);
    if (existsSync(path) && moveToDeletables(o.kok, path)) {
      return `${path} closed; the remaining files were left to the automatic cleanup.`;
    }
    return `${path}: the worktree record was removed but the folder could not be fully deleted (${rm.err || "locked file"}). The automatic cleanup will delete it once the lock is gone.`;
  }
  return `${path} closed${branch !== main ? ` (branch ${branch} deleted)` : ""}.`;
}

// ── alan kilidi ────────────────────────────────────────────────────────────────
// Genel çalışanlar (2026-10-16): aynı depoda iki çalışan aynı dosyalara dokunmasın. `calisma ac … --alan
// <klasör>` alanı `<kök>\.calisma\.alanlar.json`'a yazar; başka rolün canlı kaydıyla örtüşürse reddeder.
// Kayıt teslimde, aynı rolün aynı depoda yeni `ac`'ında ve `kapat`ta düşer; dalı silinmiş kayıt ölüdür.

export interface FieldRecord {
  rol: string;
  /** Deponun ana checkout yolu. */
  ana: string;
  dal: string;
  /** Depo köküne göre klasörler (`/` ayraçlı, küçük harf; "" = tüm depo). */
  alanlar: string[];
  zaman: string;
}

const fieldFile = (root: string) => join(workRoot(root), ".alanlar.json");

export function fieldNormalize(field: string): string {
  const a = field
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+|\/+$/g, "");
  return a === "." ? "" : a.toLowerCase();
}

/** İki alan örtüşür mü: aynı klasör, biri diğerinin içinde ya da biri tüm depo. */
export function fieldsOverlap(a: string, b: string): boolean {
  return a === "" || b === "" || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

export function readFields(root: string): FieldRecord[] {
  try {
    const v = JSON.parse(readFileSync(fieldFile(root), "utf8")) as unknown;
    return Array.isArray(v) ? (v as FieldRecord[]) : [];
  } catch {
    return [];
  }
}

function writeFields(root: string, records: FieldRecord[]) {
  mkdirSync(workRoot(root), { recursive: true });
  const file = fieldFile(root);
  writeFileSync(`${file}.tmp`, JSON.stringify(records, null, 2));
  renameSync(`${file}.tmp`, file);
}

export function releaseField(root: string, condition: (k: FieldRecord) => boolean): void {
  const records = readFields(root);
  const remaining = records.filter((k) => !condition(k));
  if (remaining.length !== records.length) writeFields(root, remaining);
}

/** Alanı kaydeder; başka rolün canlı (dalı duran) kaydıyla örtüşürse CalismaHatasi (çıkış 5). */
export function saveField(
  root: string,
  fresh: { rol: string; ana: string; dal: string; alanlar: string[] },
): FieldRecord {
  const fields = [...new Set(fresh.alanlar.map(fieldNormalize))];
  const live = readFields(root).filter((k) => existsSync(k.ana) && hasBranch(k.ana, k.dal));
  for (const k of live) {
    if (k.rol === fresh.rol || !same(k.ana, fresh.ana)) continue;
    const conflicting = fields.find((a) => k.alanlar.some((b) => fieldsOverlap(a, b)));
    if (conflicting !== undefined) {
      throw new WorkError(
        `Scope taken: ${conflicting || "(whole repo)"} — ${k.rol} (${k.dal}) is working on ${k.alanlar.map((x) => x || "(whole repo)").join(", ")} in this repository. Tell the coordinator.`,
        5,
      );
    }
  }
  const record: FieldRecord = { ...fresh, alanlar: fields, zaman: new Date().toISOString() };
  writeFields(root, [
    ...live.filter((k) => !(k.rol === fresh.rol && same(k.ana, fresh.ana))),
    record,
  ]);
  return record;
}
