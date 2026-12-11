// Canlı güncelleme: canlı checkout (repoRoot) main'de ilerleyince (`calisma teslim`) bunu algılar ve
// uygun anda koordinatörü (gerekirse web arayüzünü) yeni kodla yeniden başlatır. Terminaller ayrı
// süreçte (terminal sunucusu) olduğu için kapanmaz. Sesli konuşma, koordinatörün süren bir turu ya da
// süren görev varsa ertelenir. Yeniden başlatmayı bağımsız süreçte scripts/live-update.ps1 yapar.
//
// "Güncelle" düğmesi (2026-10-10): Direktör isteyince (iste()) HEAD'in durulmasını beklemeden ve yalnız
// koordinatör sürecindeki işler için ertelenerek (mesgulElle) uygulanır; ekip terminalleri ayrı süreçte
// olduğundan beklenmez. Koordinatör oturumlarının süren turu en fazla ELLE_KOORDINATOR_BEKLEME_MS
// beklenir, sonra kesilir (guncelleme-kesilen.ts açılışta oturuma not düşer). Durum her turda ozet()
// ile arayüze yayınlanır.
import { execFileSync } from "node:child_process";
import { type Db, readSetting, writeSetting, deleteSetting } from "@workspace/db";
import {
  LIVE_UPDATE_REQUEST_KEY,
  VERSION_STATUS_KEY,
  type VersionSummary,
  UPDATE_RECORD_KEY,
  parseLiveUpdateRecord,
  type LiveUpdateRecord,
} from "@workspace/shared";
import { startSeparate } from "./detached-process";
import { separateBodies, versionNotes } from "./release-notes";
import { join, resolve } from "node:path";
import { readFileSync, statSync } from "node:fs";
import { expectClaudeExit } from "./claude/expected-exit";
import { repoRoot } from "./env";
import type { Logger } from "./logger";

/** HEAD bu kadar süre aynı kalınca uygulanır (art arda teslimler tek seferde). */
export const STABLE_MS = 20_000;
/** Betik bu sürede koordinatörü değiştirmediyse başarısız sayılır. */
export const APP_TIMEOUT_MS = 10 * 60_000;
const POSTPONEMENT_LOG_MS = 10 * 60_000;
/**
 * Elle istekte (Güncelle) çalışan koordinatör oturumu en fazla bu kadar beklenir, sonra tur kesilerek
 * uygulanır (2026-10-29: altı proje koordinatörü sürekli meşgulken güncelleme saatlerce ertelendi).
 */
export const MANUAL_COORDINATOR_WAITING_MS = 2 * 60_000;

export interface ChangePlan {
  koordinator: boolean;
  web: boolean;
  dependency: boolean;
  /** Terminal sunucusunun yüklediği kod (ekip boştayken sunucu yeniden başlatılarak uygulanır). */
  terminalSunucusu: boolean;
  /** Masaüstü kabuğu (Electron): bir sonraki açılışta. */
  masaustu: boolean;
}

/** Terminal sunucusu sürecinin yüklediği dosyalar (test dosyaları hariç). */
export const TERMINAL_SERVER_PATHS: readonly string[] = [
  "apps/coordinator/src/terminals.ts",
  "apps/coordinator/src/team/terminals.ts",
  "apps/coordinator/src/team/claude-version.ts",
  "apps/coordinator/src/team/startup-decision.ts",
  "apps/coordinator/src/team/terminal-server.ts",
  "apps/coordinator/src/team/activity.ts",
  "apps/coordinator/src/team/todos.ts",
  "apps/coordinator/src/team/session-cleanup.ts",
  "apps/coordinator/src/team/reset-guard.ts",
  "apps/coordinator/src/team/dirty-worktree.ts",
  // terminals.ts'in yazdığı kanca betikleri: değişince diskteki kopya ancak sunucu yeniden açılınca
  // tazelenir (2026-11-16). Liste terminals.ts'in import kapsamıyla testte karşılaştırılır.
  "apps/coordinator/src/team/task-owner.ts",
  "apps/coordinator/src/team/task-ledger.ts",
  "apps/coordinator/src/team/event-hook.ts",
  "apps/coordinator/src/team/hook-files.ts",
  "apps/coordinator/src/team/awaiting-answer.ts",
  "apps/coordinator/src/team/context-output.ts",
  "apps/coordinator/src/team/input-draft.ts",
  "apps/coordinator/src/team/permission-screen.ts",
  "apps/coordinator/src/team/throttle-queue.ts",
  "apps/coordinator/src/team/helper-model.ts",
  "apps/coordinator/src/team/file-cache.ts",
  "apps/coordinator/src/team/statusline.ts",
  "apps/coordinator/src/work.ts",
  "apps/coordinator/src/check-record.ts",
  "apps/coordinator/src/affected/packages.ts",
  "apps/coordinator/src/hide-windows.ts",
  "apps/coordinator/src/claude/exe.ts",
  "apps/coordinator/src/pty-close.ts",
  "apps/coordinator/src/env.ts",
  "apps/coordinator/src/logger.ts",
  "apps/coordinator/src/outputs.ts",
  "apps/coordinator/src/plain-path.ts",
  "apps/coordinator/package.json",
  "packages/shared/",
  "packages/db/",
  // Çalışırken okunan dosyalar: @workspace/prompts ve kural tohumu (packages/prompts/team/*.md).
  // 2026-12-04: ekip → team yeniden adlandırılınca eski sunucu ENOENT verdi; liste bunu görmüyordu.
  "packages/prompts/",
  // @workspace/nazik (throttle sırası) ve ağır iş kancası (packages/nazik/hook.mjs).
  "packages/nazik/",
  // Terminallerin PATH'i (outputs.ts): klasör adıyla bağlı.
  "packages/belge/bin/",
  "packages/cad/bin/",
  "packages/eda/bin/",
  "packages/yazici/bin/",
  "apps/coordinator/bin/",
  "package.json",
  "package-lock.json",
];

const testMi = (f: string) => /\.test\.tsx?$/.test(f);

export function extractPlan(files: string[]): ChangePlan {
  const f = files.map((d) => d.replace(/\\/g, "/")).filter((d) => !testMi(d));
  const dependency = f.some((d) => /(^|\/)package(-lock)?\.json$/.test(d));
  const paket = (d: string) => d.startsWith("packages/");
  return {
    dependency: dependency,
    koordinator: dependency || f.some((d) => d.startsWith("apps/coordinator/") || paket(d)),
    web:
      dependency ||
      f.some((d) => d.startsWith("apps/web/") || (paket(d) && !d.startsWith("packages/prompts/"))),
    terminalSunucusu: f.some((d) =>
      TERMINAL_SERVER_PATHS.some((y) => (y.endsWith("/") ? d.startsWith(y) : d === y)),
    ),
    masaustu: f.some((d) => d.startsWith("apps/desktop/")),
  };
}

export interface GitReader {
  head(): string | null;
  dal(): string | null;
  /** İzlenen dosyalarda commit'lenmemiş değişiklik yok mu? */
  clean(): boolean;
  changed(a: string, b: string): string[];
  /** a..b aralığındaki birleştirme dışı commit'lerin gövdeleri (yeniden eskiye). */
  bodies?(a: string, b: string): string[];
}

export function gitReader(root: string = repoRoot): GitReader {
  const git = (args: string[]): string | null => {
    try {
      return execFileSync("git", args, { cwd: root, windowsHide: true, timeout: 10_000 })
        .toString()
        .trim();
    } catch {
      return null;
    }
  };
  // Eşzamanlı git süreci olay döngüsünü her çağrıda ~100–130 ms kilitliyordu (5 sn'lik turda 3–5 kez):
  // HEAD ve dal .git dosyalarından okunur (alışılmadık durumda git); iki tam commit arasındaki
  // diff/log sonucu değişmez, saklanır.
  const pairs = new Map<string, string>();
  const pair = (a: string, b: string, args: string[]): string | null => {
    if (!FULL_SHA.test(a) || !FULL_SHA.test(b)) return git(args);
    const key = args.join("\u0000");
    const hit = pairs.get(key);
    if (hit !== undefined) return hit;
    const out = git(args);
    if (out !== null) {
      if (pairs.size >= 50) pairs.clear();
      pairs.set(key, out);
    }
    return out;
  };
  return {
    head: () => readGitHead(root)?.sha ?? git(["rev-parse", "HEAD"]),
    dal: () => {
      const h = readGitHead(root);
      return h ? h.branch : git(["symbolic-ref", "--short", "HEAD"]);
    },
    clean: () => git(["status", "--porcelain", "--untracked-files=no"]) === "",
    // --no-renames: taşınan dosyanın eski yolu da listelenir (eski kod eski yolu okur).
    changed: (a, b) =>
      (pair(a, b, ["diff", "--name-only", "--no-renames", a, b]) ?? "")
        .split(/\r?\n/)
        .filter(Boolean),
    bodies: (a, b) =>
      separateBodies(pair(a, b, ["log", "--no-merges", "--format=%B%x1e", `${a}..${b}`]) ?? ""),
  };
}

const FULL_SHA = /^[0-9a-f]{40}$/;

/**
 * HEAD'i git süreci açmadan okur: `.git/HEAD` → dal ref'i (gevşek dosya ya da packed-refs) → commit.
 * Yalnız sıradan depo klasöründe (`.git` klasör); worktree, eksik ref ya da beklenmeyen biçimde null
 * döner ve çağıran git'e düşer. Ayrık HEAD'de dal null (symbolic-ref de orada hata verir).
 */
export function readGitHead(root: string): { sha: string; branch: string | null } | null {
  try {
    const dir = join(root, ".git");
    if (!statSync(dir).isDirectory()) return null;
    const head = readFileSync(join(dir, "HEAD"), "utf8").trim();
    if (FULL_SHA.test(head)) return { sha: head, branch: null };
    const m = /^ref: (refs\/heads\/(\S+))$/.exec(head);
    if (!m) return null;
    const ref = m[1]!;
    const branch = m[2]!;
    let sha: string | undefined;
    try {
      sha = readFileSync(join(dir, ref), "utf8").trim();
    } catch {
      sha = readFileSync(join(dir, "packed-refs"), "utf8")
        .split(/\r?\n/)
        .find((l) => l.endsWith(` ${ref}`))
        ?.slice(0, 40);
    }
    return sha && FULL_SHA.test(sha) ? { sha, branch } : null;
  } catch {
    return null;
  }
}

/**
 * Terminal sunucusu eski kodla mı çalışıyor: açıldığı commit ile şimdiki HEAD arasında sunucunun
 * yüklediği ya da okuduğu dosyalar değişti, ya da sunucu başka bir depo klasöründen (taşınmadan önceki
 * yer) çalışıyor.
 */
export function isTerminalServerOld(
  commit: string | null,
  git: GitReader,
  depo?: string,
  root: string = repoRoot,
): boolean {
  if (depo && !samePath(depo, root)) return true;
  const head = git.head();
  if (!commit || !head || commit === head) return false;
  return extractPlan(git.changed(commit, head)).terminalSunucusu;
}

/** Windows'ta klasör adları büyük/küçük harf duyarsız. */
function samePath(a: string, b: string): boolean {
  const norm = (p: string) => {
    const r = resolve(p).replace(/[\\/]+$/, "");
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

export interface AppRequest {
  onceki: string;
  hedef: string;
  plan: ChangePlan;
}

export type UpdateResult =
  "yok" | "bekliyor" | "kirli" | "benimsendi" | "ertelendi" | "uygulandi" | "basarisiz";

export interface LiveUpdateDependency {
  git: GitReader;
  log: Logger;
  /** Neden şimdi yeniden başlatılamaz (uygunsa null). */
  busy: () => string | null;
  /** Elle istekte yalnız koordinatör sürecindeki işler (yoksa mesgul). */
  busyManual?: () => string | null;
  /**
   * Elle istekte süre sınırlı beklenen meşguliyet (koordinatör oturumunun süren turu): istekten sonra
   * ELLE_KOORDINATOR_BEKLEME_MS dolunca yok sayılır ve tur kesilerek uygulanır.
   */
  coordinatorBusy?: () => string | null;
  /** Betiğin son kaydı (settings.guncelleme); derleme hatasını beklemeden görmek için. */
  lastRecord?: () => LiveUpdateRecord | null;
  /** Yeniden başlatmayı bağımsız süreçte başlatır (bu süreç orada kapatılır). */
  apply: (request: AppRequest) => void;
  /**
   * Bu sürecin çalıştırdığı kodun commit'i; verilmezse açılıştaki HEAD. Geri alma klasöründen
   * çalışırken (rollback-state.ts) `git` ana checkout'u okur, çalışan commit ondan farklıdır.
   */
  running?: string | null;
  /** Açılışta başarısız sayılan hedef (geri alınan güncelleme): HEAD ilerleyene ya da elle isteğe dek denenmez. */
  failedTarget?: string | null;
  now?: () => number;
}

export class LiveUpdate {
  /** Bu sürecin çalıştırdığı kodun commit'i. */
  calisan: string | null;
  private gorulen: string | null = null;
  private seenTime = 0;
  private appTime = 0;
  private failedTarget: string | null = null;
  private lastPostponementLog = 0;
  private dirtyNotified = false;
  private manual = false;
  private manualTime = 0;
  private bekleme: string | null = null;
  private planCache: { anahtar: string; required: boolean } | null = null;
  private notCache: { anahtar: string; notlar: string[]; notsuz: number } | null = null;

  constructor(private readonly d: LiveUpdateDependency) {
    this.calisan = d.running !== undefined ? d.running : d.git.head();
    this.failedTarget = d.failedTarget ?? null;
  }

  /** Direktör "Güncelle"ye bastı: önceki başarısız hedef de yeniden denenir. */
  request(): void {
    // Tekrar basmak bekleme süresini baştan başlatmaz.
    if (!this.manual) this.manualTime = this.now;
    this.manual = true;
    this.failedTarget = null;
  }

  /** Elle istekte koordinatörün süren turu: süre dolmadıysa bekleme nedeni, dolduysa null. */
  private coordinatorWaiting(now: number): string | null {
    const reason = this.d.coordinatorBusy?.() ?? null;
    if (!reason) return null;
    const remaining = MANUAL_COORDINATOR_WAITING_MS - (now - this.manualTime);
    if (remaining <= 0) return null;
    return `${reason}; the turn will be cut and the update applied in at most ${Math.ceil(remaining / 1000)} s`;
  }

  /** Arayüzün göstereceği durum. */
  ozet(): VersionSummary {
    const head = this.d.git.head();
    const time = new Date(this.now).toISOString();
    const base = { running: this.calisan, target: head, time };
    if (!head || !this.calisan || head === this.calisan)
      return { ...base, status: this.appTime ? "uygulaniyor" : "guncel", waiting: null };
    const withNote = { ...base, ...this.notlar(head) };
    if (this.appTime) return { ...withNote, status: "uygulaniyor", waiting: null };
    if (!this.restartRequired(head)) return { ...base, status: "guncel", waiting: null };
    if (head === this.failedTarget) return { ...withNote, status: "basarisiz", waiting: null };
    if (this.manual) return { ...withNote, status: "istendi", waiting: this.bekleme };
    return { ...withNote, status: "hazir", waiting: null };
  }

  /** Güncellenince gelecek değişikliklerin notları (aralık değişmedikçe git bir kez okunur). */
  private notlar(head: string): { notes: string[]; withoutNotes: number } {
    const key = `${this.calisan}..${head}`;
    if (this.notCache?.anahtar !== key) {
      const bodies = this.d.git.bodies?.(this.calisan!, head) ?? [];
      this.notCache = { anahtar: key, ...versionNotes(bodies) };
    }
    return { notes: this.notCache.notlar, withoutNotes: this.notCache.notsuz };
  }

  private restartRequired(head: string): boolean {
    const key = `${this.calisan}..${head}`;
    if (this.planCache?.anahtar !== key) {
      const plan = extractPlan(this.d.git.changed(this.calisan!, head));
      this.planCache = { anahtar: key, required: plan.koordinator || plan.web };
    }
    return this.planCache.required;
  }

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  tick(): UpdateResult {
    const { git, log } = this.d;
    const now = this.now;
    const head = git.head();
    if (!head || !this.calisan || head === this.calisan || head === this.failedTarget) {
      if (head === this.calisan) this.manual = false;
      return "yok";
    }
    if (this.appTime) {
      // Derleme hata verdiyse betik eski sürümü bırakıp çıkar; zaman aşımını beklemeden işaretle.
      const record = this.d.lastRecord?.();
      const buildError = record?.status === "basarisiz" && Date.parse(record.time) >= this.appTime;
      if (!buildError && now - this.appTime < APP_TIMEOUT_MS) return "bekliyor";
      log.error({ hedef: head }, "live update: could not switch to the new version");
      this.appTime = 0;
      this.failedTarget = head;
      this.manual = false;
      return "basarisiz";
    }
    if (head !== this.gorulen) {
      this.gorulen = head;
      this.seenTime = now;
      this.dirtyNotified = false;
      if (!this.manual) return "bekliyor";
    }
    if (!this.manual && now - this.seenTime < STABLE_MS) return "bekliyor";
    if (git.dal() !== "main" || !git.clean()) {
      if (!this.dirtyNotified) log.warn({ head }, "live update: checkout is not main or is dirty");
      this.dirtyNotified = true;
      this.bekleme = "main checkout is not clean";
      return "kirli";
    }
    const plan = extractPlan(git.changed(this.calisan, head));
    if (!plan.koordinator && !plan.web) {
      log.info({ onceki: this.calisan, hedef: head, plan }, "live update: no restart needed");
      this.calisan = head;
      return "benimsendi";
    }
    const reason = this.manual
      ? ((this.d.busyManual ?? this.d.busy)() ?? this.coordinatorWaiting(now))
      : this.d.busy();
    this.bekleme = reason;
    if (reason) {
      if (now - this.lastPostponementLog > POSTPONEMENT_LOG_MS) {
        this.lastPostponementLog = now;
        log.info({ neden: reason, hedef: head }, "live update postponed");
      }
      return "ertelendi";
    }
    this.appTime = now;
    log.info(
      { onceki: this.calisan, hedef: head, plan, manual: this.manual },
      "live update being applied",
    );
    // Betik servisleri kapatırken Claude süreçleri de sonlanır: beklenen kapanış.
    expectClaudeExit(now);
    this.d.apply({ onceki: this.calisan, hedef: head, plan });
    return "uygulandi";
  }
}

/** Web'in yazdığı "Güncelle" isteğini alır ve siler (varsa true). */
export function takeManualRequest(db: Db): boolean {
  return deleteSetting(db, LIVE_UPDATE_REQUEST_KEY);
}

export function writeVersionStatus(db: Db, summary: VersionSummary): void {
  const value = JSON.stringify(summary);
  writeSetting(db, VERSION_STATUS_KEY, value);
}

/** Betiğin son kaydı (scripts/record-update.mjs → settings.update_record). */
export function lastUpdateRecord(db: Db): LiveUpdateRecord | null {
  return parseLiveUpdateRecord(readSetting(db, UPDATE_RECORD_KEY));
}

/**
 * scripts/live-update.ps1'i koordinatörün süreç ağacı dışında ve penceresiz başlatır (betik bu
 * süreci kapatır). Gizli konsol (CREATE_NO_WINDOW): betik [Console] ayarlarını kullanır.
 */
export function startLiveUpdate(request: AppRequest, root: string = repoRoot): void {
  if (process.platform !== "win32") return;
  startSeparate(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-WindowStyle",
      "Hidden",
      "-File",
      resolve(root, "scripts", "live-update.ps1"),
      "-Onceki",
      request.onceki,
      "-Hedef",
      request.hedef,
      ...(request.plan.web ? ["-Web"] : []),
      ...(request.plan.dependency ? ["-Bagimlilik"] : []),
      "-Ayrik", // ayriBaslat zaten ağaç dışında açar; betik kendini yeniden açmasın
    ],
    { cwd: root },
  );
}
