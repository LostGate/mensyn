// Sürüm klasörü düzeninde (kullanıcı kurulumu, Mensyn Aşama 3) güncelleme. Kendiliğinden kurulum yok:
// koordinatör günde bir kez ana depodan etiketleri indirir (dışarı veri göndermez), yeni sürüm varsa
// arayüzde "Mensyn vX hazır · Güncelle" görünür. Basılınca (ya da Ayarlar'da "Önceki sürüme dön")
// koordinatör uygun anı bekler ve scripts/core-update.mjs'i kendi ağacı dışında başlatır; betik servisleri
// durdurup bağlantıyı çevirir. Yarıda kalmış güncelleme (betik öldü) görülürse geri dönüş başlatılır.
// Geliştirici kurulumunda (system gerçek checkout) bu sınıf kurulmaz; live-update.ts çalışır.
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { VersionSummary } from "@workspace/shared";
import * as cv from "@workspace/shared/core-version";
import type { Logger } from "./logger";
import { startSeparate } from "./detached-process";
import { versionNotes } from "./release-notes";

export const FETCH_INTERVAL_MS = 24 * 60 * 60_000;
/** npm ci + derleme uzun sürebilir; betik bu süre içinde günlüğe son adımı yazmazsa başarısız sayılır. */
export const CORE_APP_TIMEOUT_MS = 45 * 60_000;
export const MANUAL_COORDINATOR_WAITING_MS = 2 * 60_000;

export type CoreRequest = "update" | "rollback" | "restore";
/** Bütünlük açılışta, güncellemeden önce (betik) ve saatte bir; geri yükleme sürerken daha sık. */
export const INTEGRITY_INTERVAL_MS = 60 * 60_000;
export const INTEGRITY_RESTORING_MS = 30_000;

export interface CoreView {
  current: string | null;
  previous: string | null;
  newest: string | null;
  journal: cv.Journal | null;
}

export interface CoreUpdateDependency {
  log: Logger;
  /** Bağlantı, durum dosyası ve (önbellekteki) etiketlerden anlık görünüm. */
  view: () => CoreView;
  /** Ana depodan etiketleri indirir (yavaş olabilir; arka planda). */
  fetch: () => Promise<void>;
  /** Günlük indirme açık mı (.env WORKSPACE_UPDATE_CHECK=off kapatır); verilmezse açık. */
  autoFetch?: () => boolean;
  bodies: (from: string, to: string) => string[];
  busyManual: () => string | null;
  coordinatorBusy?: () => string | null;
  /** Betiği başlatır (bu süreç orada kapatılır). */
  apply: (kind: CoreRequest, target: string) => void;
  /** Yarıda kalmış güncellemenin geri dönüşünü başlatır. */
  recover: () => void;
  isAbandoned?: (journal: cv.Journal | null) => boolean;
  /** Etkin sürüm etiketle aynı mı (core-version.mjs checkIntegrity); verilmezse denetim yok. */
  integrity?: () => cv.Integrity;
  now?: () => number;
}

export class CoreUpdate {
  private manual: CoreRequest | null = null;
  private manualTime = 0;
  private waiting: string | null = null;
  private appTime = 0;
  private appTarget: string | null = null;
  private failedTarget: string | null = null;
  private lastFetch = 0;
  private fetching = false;
  private recovered: string | null = null;
  private notCache: { key: string; notlar: string[]; notsuz: number } | null = null;
  private integ: cv.Integrity | null = null;
  private integAt = 0;
  private restoringSince = 0;

  constructor(private readonly d: CoreUpdateDependency) {}

  /** Bütünlüğü şimdi denetler (açılışta ve sürelerle tick'ten). */
  checkIntegrity(): cv.Integrity | null {
    if (!this.d.integrity) return null;
    this.integAt = this.now;
    try {
      this.integ = this.d.integrity();
    } catch (error) {
      this.d.log.warn({ err: error }, "core integrity check failed");
      return this.integ;
    }
    if (this.integ.state === "modified")
      this.d.log.warn(
        { changed: this.integ.changed.slice(0, 20) },
        "core differs from its signed tag",
      );
    else if (this.integ.state === "unsigned")
      this.d.log.warn(
        { signature: this.integ.signature },
        "core tag signature could not be verified",
      );
    if (this.restoringSince && this.integ.state !== "modified") this.restoringSince = 0;
    return this.integ;
  }

  private maybeIntegrity(): void {
    if (!this.d.integrity) return;
    if (this.restoringSince && this.now - this.restoringSince > CORE_APP_TIMEOUT_MS)
      this.restoringSince = 0;
    const every = this.restoringSince ? INTEGRITY_RESTORING_MS : INTEGRITY_INTERVAL_MS;
    if (!this.integAt || this.now - this.integAt >= every) this.checkIntegrity();
  }

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  request(kind: CoreRequest): void {
    if (this.manual !== kind) this.manualTime = this.now;
    this.manual = kind;
    if (kind === "update") this.failedTarget = null;
  }

  private target(v: CoreView): string | null {
    if (this.manual === "restore") return this.integ?.state === "modified" ? v.current : null;
    return this.manual === "rollback" ? v.previous : v.newest;
  }

  private installView(): NonNullable<VersionSummary["install"]> {
    const i = this.integ;
    return {
      kind: "user",
      core: i
        ? {
            state: i.state,
            changed: i.changed.slice(0, 20),
            checkedAt: i.checkedAt,
            restoring: this.restoringSince > 0 || this.manual === "restore",
            signer: i.signature?.principal ?? null,
          }
        : null,
    };
  }

  ozet(): VersionSummary {
    const v = this.d.view();
    const time = new Date(this.now).toISOString();
    const release = { running: v.current, target: v.newest, previous: v.previous };
    const base = {
      running: v.current,
      target: v.newest,
      time,
      release,
      install: this.installView(),
    };
    if (this.appTime)
      return { ...base, target: this.appTarget, status: "uygulaniyor", waiting: null };
    if (this.manual === "rollback")
      return { ...base, target: v.previous, status: "istendi", waiting: this.waiting };
    if (this.manual === "restore") return { ...base, status: "guncel", waiting: this.waiting };
    if (!v.newest || !v.current) return { ...base, status: "guncel", waiting: null };
    const notes = this.notes(v.current, v.newest);
    if (this.manual) return { ...base, ...notes, status: "istendi", waiting: this.waiting };
    if (v.newest === this.failedTarget)
      return { ...base, ...notes, status: "basarisiz", waiting: null };
    return { ...base, ...notes, status: "hazir", waiting: null };
  }

  private notes(from: string, to: string): { notes: string[]; withoutNotes: number } {
    const key = `${from}..${to}`;
    if (this.notCache?.key !== key) {
      let bodies: string[] = [];
      try {
        bodies = this.d.bodies(from, to);
      } catch {
        // etiket henüz indirilmemiş olabilir
      }
      this.notCache = { key, ...versionNotes(bodies) };
    }
    return { notes: this.notCache.notlar, withoutNotes: this.notCache.notsuz };
  }

  private maybeFetch(): void {
    if (this.fetching || this.now - this.lastFetch < FETCH_INTERVAL_MS) return;
    if (this.d.autoFetch && !this.d.autoFetch()) return;
    this.fetching = true;
    this.lastFetch = this.now;
    this.d
      .fetch()
      .catch((error: unknown) => this.d.log.warn({ err: error }, "core update: fetch failed"))
      .finally(() => {
        this.fetching = false;
      });
  }

  tick(): "yok" | "kurtariliyor" | "bekliyor" | "ertelendi" | "uygulandi" | "basarisiz" {
    const now = this.now;
    this.maybeFetch();
    this.maybeIntegrity();
    const v = this.d.view();
    const j = v.journal;
    const abandoned = this.d.isAbandoned ?? ((x: cv.Journal | null) => cv.isAbandoned(x));
    if (j && abandoned(j) && this.recovered !== j.id) {
      this.recovered = j.id;
      this.d.log.warn({ journal: j }, "core update: interrupted update found; rolling back");
      this.d.recover();
      return "kurtariliyor";
    }
    if (this.appTime) {
      // Betiğin günlüğü bu istekten sonra son adıma geldiyse (hazırlık hatası: servisler hiç durmadı).
      const mine = j && Date.parse(j.startedAt) >= this.appTime - 5_000 && j.to === this.appTarget;
      if (mine && (j.phase === "failed" || j.phase === "rolled-back")) {
        this.failedTarget = this.appTarget;
        this.appTime = 0;
        return "basarisiz";
      }
      if (mine && j.phase === "done") {
        this.appTime = 0;
        return "yok";
      }
      if (now - this.appTime < CORE_APP_TIMEOUT_MS) return "bekliyor";
      this.d.log.error({ hedef: this.appTarget }, "core update: the update script did not finish");
      this.failedTarget = this.appTarget;
      this.appTime = 0;
      return "basarisiz";
    }
    if (!this.manual) return "yok";
    const target = this.target(v);
    if (!target) {
      this.manual = null;
      return "yok";
    }
    const reason = this.d.busyManual() ?? this.coordinatorWaiting(now);
    this.waiting = reason;
    if (reason) return "ertelendi";
    const kind = this.manual;
    this.manual = null;
    if (kind === "restore") {
      // Betik servisleri durdurup açar; koordinatör yeniden açılınca açılış denetimi temiz görür.
      this.restoringSince = now;
      this.d.log.info({ version: target }, "core restore being applied");
      this.d.apply(kind, target);
      return "uygulandi";
    }
    this.appTime = now;
    this.appTarget = target;
    this.d.log.info({ kind, from: v.current, to: target }, "core update being applied");
    this.d.apply(kind, target);
    return "uygulandi";
  }

  private coordinatorWaiting(now: number): string | null {
    const reason = this.d.coordinatorBusy?.() ?? null;
    if (!reason) return null;
    return now - this.manualTime < MANUAL_COORDINATOR_WAITING_MS ? reason : null;
  }
}

/** Gerçek düzen için görünüm: etiket listesi önbellekte, yalnız indirmeden sonra yenilenir. */
export function coreView(root: string): { view: () => CoreView; refresh: () => void } {
  let available: string[] = [];
  // İmza denetimi (ssh-keygen) her görünümde değil: etiket listesi ya da etkin sürüm değişince.
  let newest: { key: string; tag: string | null } | null = null;
  const newestFor = (current: string | null): string | null => {
    const key = `${current}|${available.join(",")}`;
    if (newest?.key !== key) newest = { key, tag: cv.newestVerified(root, available, current) };
    return newest.tag;
  };
  const refresh = () => {
    try {
      available = cv.availableVersions(root);
    } catch {
      available = [];
    }
  };
  refresh();
  return {
    refresh,
    view: () => {
      const current = cv.currentVersion(root);
      const state = cv.readState(root);
      const installed = cv.installedVersions(root);
      return {
        current,
        previous:
          state.previous && state.previous !== current && installed.includes(state.previous)
            ? state.previous
            : null,
        newest: newestFor(current),
        journal: cv.readJournal(root),
      };
    },
  };
}

/**
 * scripts/core-update.mjs'i etkin sürümün gerçek yolundan, ağaç dışında başlatır. Bağlantı çevrilince de
 * betik aynı (değişmez) sürüm klasöründen çalışır.
 */
export function startCoreScript(root: string, args: string[], outputLog: string): void {
  const script = join(realpathSync(join(root, "system")), "scripts", "core-update.mjs");
  startSeparate(process.execPath, [script, ...args, "--root", root], {
    cwd: root,
    cikti: outputLog,
  });
}
