// Sürüm klasörüyle güncelleme ve geri dönüş (Mensyn Aşama 3, plan 3.4). Yalnız sürüm klasörü düzeninde
// (`<kök>\system` → `core\vX` bağlantısı) çalışır; geliştirici kurulumunda canlı güncelleme
// (live-update.ps1) aynen sürer.
//
//   hazırla (eski sürüm çalışıyor) → anlık kopya → durdur → bağlantıyı çevir → başlat → sağlık + ekip
//   geçmezse: durdur → bağlantı eski sürüme → DB yalnız göç çalıştıysa anlık kopyadan → eski sürümü başlat
//
// Her adım `core\update-journal.json`a yazılır; süreç ölür ya da elektrik kesilirse `recover` (start.ps1
// soğuk başlangıçta, koordinatör çalışırken) günlüğe bakıp eski sürüme döner. Bağlantı tek adımda
// çevrilir (set-junction.ps1): arada `system`in olmadığı bir an yoktur.
//
// Kullanım (koordinatör bu betiği etkin sürümün GERÇEK yolundan, kendi ağacı dışında başlatır; betik
// bağlantı çevrilince de aynı dosyadan çalışmaya devam eder):
//   node core-update.mjs update   --root <kök> [--to vX.Y.Z] [--rollback] [--simulate <nokta>]
//   node core-update.mjs recover  --root <kök> [--restart]     çıkış 10: bağlantı değişti (start.ps1 kendini yeniden açar)
//   node core-update.mjs status   --root <kök>
//   node core-update.mjs fetch    --root <kök>
//   node core-update.mjs prepare  --root <kök> --to vX.Y.Z      (yalnız hazırlık; çalışan sürüme dokunmaz)
//   node core-update.mjs adopt    --root <kök> --upstream <depo> --tag vX.Y.Z [--skip-install]
//   node core-update.mjs integrity --root <kök>                 etkin sürüm etiketle aynı mı (JSON)
//   node core-update.mjs restore  --root <kök>                  değişen çekirdeği etikete geri getirir
// İmza (Aşama 2): yalnız güvenilen anahtarla (core\trusted_signers) imzalı etiket kurulur; sürüm klasöründeki
// git'li dosyalar salt okunur (çekirdek kilidi, core-lock.mjs).
// --simulate: prepare-fail | disk-full | crash-before-switch | crash-after-switch | health (deneme)
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as cv from "../packages/shared/src/core-version.mjs";
import { dataFolder, envFileFor } from "../packages/shared/src/yerlesim.mjs";
import { isMainModule } from "../packages/shared/src/main-module.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Deneme için bilerek yarıda bırakma: geri dönüş yapılmadan süreç biter (öldürülmüş gibi). */
export class SimulatedCrash extends Error {}

/** `.env`'den bir değer (yoksa varsayılan). @param {string} root */
export function readEnv(root) {
  const file = envFileFor(join(resolve(root), "system"));
  /** @type {Record<string, string>} */
  const out = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*([^#]*)/.exec(line);
      if (m && m[2].trim()) out[m[1]] = m[2].trim();
    }
  }
  return {
    values: out,
    logDir: out.LOG_DIR ?? join(dataFolder(resolve(root)), "logs"),
    dbPath: out.DB_PATH ?? null,
    webPort: Number(out.WEB_PORT ?? 4100),
    testMode: out.WORKSPACE_TEST_MODE === "1",
  };
}

/** @param {string} logFile */
function makeLog(logFile) {
  return (/** @type {string} */ message) => {
    const line = `${new Date().toISOString().slice(0, 19)} [surum ${process.pid}] ${message}\n`;
    try {
      mkdirSync(dirname(logFile), { recursive: true });
      appendFileSync(logFile, line);
    } catch {
      // günlük yazılamazsa güncelleme yine sürer
    }
  };
}

/**
 * @typedef {object} Ops
 * @property {(dir: string) => void} install
 * @property {(dir: string) => void} build
 * @property {(dir: string) => void} smoke
 * @property {(dest: string) => number | null} snapshotDb  anlık kopya; uygulanmış göç sayısı
 * @property {() => number | null} migrationCount
 * @property {(snapshot: string, keepDir: string) => void} restoreDb
 * @property {(versionDir: string) => void} stopServices
 * @property {() => void} startServices
 * @property {(file: string) => void} teamSnapshot
 * @property {(file: string) => void} teamCheck
 * @property {(commit: string) => void} health
 * @property {(link: string, target: string) => void} setJunction
 * @property {(status: string, detail: string, version: string | null) => void} record
 * @property {(message: string) => void} log
 */

/**
 * Alt süreçlerin ortamı: bu kökün .env değerleri ortamdakileri ezer. .env yükleyicisi (env-file.ts) tanımlı
 * değişkene dokunmaz; başka kökten (ör. canlı kurulumun terminalinden) devralınan DB_PATH/WEB_PORT ile
 * servisler yanlış veritabanını açmasın.
 */
let childEnv = process.env;

/** @param {string} cmd @param {string[]} args @param {import("node:child_process").ExecFileSyncOptions} [o] */
function run(cmd, args, o = {}) {
  return execFileSync(cmd, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    env: childEnv,
    ...o,
  });
}

/** @param {string} script @param {string[]} args */
function ps(script, args = []) {
  return run(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, ...args],
    {
      timeout: 15 * 60_000,
    },
  );
}

/** Bağlantıyı tek adımda çevirir (set-junction.ps1). @param {string} link @param {string} target */
export function setJunctionPs(link, target) {
  ps(join(HERE, "set-junction.ps1"), ["-Path", link, "-Target", target]);
}

/** Gerçek işlemler. @param {string} root @returns {Ops} */
export function defaultOps(root) {
  const r = resolve(root);
  const env = readEnv(r);
  childEnv = { ...process.env, ...env.values, WORKSPACE_ROOT: env.values.WORKSPACE_ROOT ?? r };
  const log = makeLog(join(env.logDir, "update.log"));
  const system = join(r, "system");
  // better-sqlite3 bu betiğin sürümünden yüklenir (çalışırken silinmeyen sürüm: geri dönüş hedefi).
  const requireHere = createRequire(join(HERE, "..", "package.json"));
  const openDb = (/** @type {string} */ p) => {
    const Database = requireHere("better-sqlite3");
    const db = new Database(p);
    db.pragma("busy_timeout = 5000");
    return db;
  };
  const countMigrations = (/** @type {any} */ db) => {
    try {
      return Number(db.prepare("select count(*) as n from __drizzle_migrations").get().n);
    } catch {
      return 0;
    }
  };
  const tsx = (/** @type {string} */ dir, /** @type {string[]} */ args) =>
    run(process.execPath, [join(dir, "node_modules", "tsx", "dist", "cli.mjs"), ...args], {
      cwd: dir,
      timeout: 5 * 60_000,
    });
  return {
    log,
    install(dir) {
      run("cmd.exe", ["/d", "/s", "/c", "npm ci --no-audit --no-fund"], {
        cwd: dir,
        timeout: 30 * 60_000,
      });
      // npm ci Electron ikilisini indirmiyor (kilit dosyasında kurulum betiği işaretsiz; setup.ps1 ile aynı
      // önlem): masaüstü uygulaması yeni sürüm klasöründe de açılsın.
      const electron = join(dir, "node_modules", "electron", "install.js");
      if (existsSync(electron))
        run(process.execPath, [electron], { cwd: dir, timeout: 15 * 60_000 });
    },
    build(dir) {
      const buildLog = join(env.logDir, "web-build.log");
      const q = (/** @type {string} */ s) => `'${s.replace(/'/g, "''")}'`;
      run(
        "powershell.exe",
        [
          "-NoProfile",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          `$ErrorActionPreference='Stop'; Set-Location -LiteralPath ${q(dir)}; . ${q(join(dir, "scripts", "web-build.ps1"))}; ` +
            `Invoke-WebBuild ${q(dir)} '.next' ${q(buildLog)}; Set-WebActive ${q(dir)} '.next'`,
        ],
        { cwd: dir, timeout: 30 * 60_000 },
      );
    },
    smoke(dir) {
      if (!existsSync(join(dir, "apps", "web", ".next", "BUILD_ID")))
        throw new Error("web build missing");
      // Bağımlılıklar yükleniyor mu (yarım npm ci): reddedilen söz süreci sıfır dışı kodla bitirir.
      tsx(dir, [
        "-e",
        "(async () => { await import('@workspace/shared'); await import('@workspace/db'); })()",
      ]);
    },
    snapshotDb(dest) {
      if (!env.dbPath || !existsSync(env.dbPath)) return null;
      mkdirSync(dirname(dest), { recursive: true });
      const db = openDb(env.dbPath);
      try {
        db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
        return countMigrations(db);
      } finally {
        db.close();
      }
    },
    migrationCount() {
      if (!env.dbPath || !existsSync(env.dbPath)) return null;
      const db = openDb(env.dbPath);
      try {
        return countMigrations(db);
      } finally {
        db.close();
      }
    },
    restoreDb(snapshot, keepDir) {
      if (!env.dbPath) return;
      mkdirSync(keepDir, { recursive: true });
      // Arada yazılan veri silinmez: başarısız sürümün DB'si yedek klasöründe kalır.
      for (const ext of ["", "-wal", "-shm"]) {
        const f = env.dbPath + ext;
        if (existsSync(f)) renameSync(f, join(keepDir, `failed-${basename(f)}`));
      }
      copyFileSync(snapshot, env.dbPath);
    },
    stopServices(versionDir) {
      ps(join(versionDir, "scripts", "stop.ps1"), ["-TerminallerKalsin"]);
    },
    startServices() {
      ps(join(system, "scripts", "start.ps1"), ["-Sessiz"]);
    },
    teamSnapshot(file) {
      try {
        tsx(system, [
          join(system, "scripts", "team-check.mts"),
          String(env.webPort),
          "--anlik",
          file,
        ]);
      } catch (e) {
        log(`team snapshot failed: ${/** @type {Error} */ (e).message}`);
      }
    },
    teamCheck(file) {
      if (env.testMode) {
        log("trial mode (WORKSPACE_TEST_MODE=1): no team terminals; team check skipped");
        return;
      }
      tsx(system, [
        join(system, "scripts", "team-check.mts"),
        String(env.webPort),
        "90",
        "--onceki",
        file,
      ]);
    },
    health(commit) {
      const deadline = Date.now() + 120_000;
      let last = "no answer";
      while (Date.now() < deadline) {
        try {
          const out = run(
            "powershell.exe",
            [
              "-NoProfile",
              "-Command",
              `(Invoke-RestMethod -TimeoutSec 5 -Uri 'http://127.0.0.1:${env.webPort}/api/health') | ConvertTo-Json -Compress`,
            ],
            { timeout: 20_000 },
          );
          const h = JSON.parse(out);
          const c = String(h.commit ?? "");
          if (h.ok && h.coordinator?.alive && c && (commit.startsWith(c) || c.startsWith(commit)))
            return;
          last = `ok=${h.ok} alive=${h.coordinator?.alive} commit=${c}`;
        } catch (e) {
          last = /** @type {Error} */ (e).message.split("\n")[0];
        }
        execFileSync(process.execPath, ["-e", "setTimeout(()=>{},2000)"], { windowsHide: true });
      }
      throw new Error(`health check failed (${last})`);
    },
    setJunction: setJunctionPs,
    record(status, detail, version) {
      log(`[${status}] ${version ?? ""} ${detail}`);
      if (!env.dbPath || !existsSync(env.dbPath)) return;
      try {
        run(process.execPath, [
          join(HERE, "record-update.mjs"),
          env.dbPath,
          status,
          version ?? "",
          detail,
        ]);
      } catch (e) {
        log(`record failed: ${/** @type {Error} */ (e).message}`);
      }
    },
  };
}

/** @param {string} lock @param {(pid: number) => boolean} alive */
function acquireLock(lock, alive) {
  mkdirSync(dirname(lock), { recursive: true });
  try {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), {
      flag: "wx",
    });
    return true;
  } catch {
    const held = cv.readJson(lock);
    if (held && held.pid !== process.pid && alive(held.pid)) return false;
    writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
    return true;
  }
}

/** Sürüm klasöründeki derleme bu sürüme mi ait. @param {string} dir */
function buildReady(dir) {
  const stamp = join(dir, "apps", "web", ".next", "workspace-build.txt");
  if (!existsSync(join(dir, "apps", "web", ".next", "BUILD_ID")) || !existsSync(stamp))
    return false;
  try {
    return readFileSync(stamp, "utf8").trim() === cv.git(["rev-parse", "HEAD"], dir);
  } catch {
    return false;
  }
}

/**
 * Sürüm klasörünü kurulmaya hazır hale getirir: worktree, bağımlılıklar, web derlemesi, duman testi.
 * Hazırsa hiçbir şey yapmaz. Çalışan sürüme dokunmaz (güncellemeden önce de çağrılabilir).
 * İçerik imzası doğrulanan commit'ten açılır (etiket adı sonradan başka yere taşınsa da).
 * @param {string} root @param {string} tag @param {Ops} ops @param {string} commit doğrulanan commit (verifyTag)
 */
export function prepareVersion(root, tag, ops, commit) {
  if (!commit) throw new Error(`${tag}: prepare needs the verified commit`);
  const existing = join(cv.corePaths(root).core, tag);
  // Güncelleme her zaman temiz sürümü kurar: önceden hazırlanmış klasör değiştiyse yeniden açılır.
  if (existsSync(join(existing, ".git")) && tag !== cv.currentVersion(root)) {
    const f = cv.folderChanges(root, tag, commit);
    if (!f.clean) {
      ops.log(
        `${tag} folder changed (${f.changed.slice(0, 5).join(", ")}); recreating it from the tag`,
      );
      cv.removeVersionFolder(root, tag);
    }
  }
  const dir = cv.addVersionFolder(root, tag, commit);
  if (!existsSync(join(dir, "node_modules"))) ops.install(dir);
  if (!buildReady(dir)) ops.build(dir);
  ops.smoke(dir);
  cv.setTrackedReadOnly(dir, true);
  return dir;
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/**
 * Geri dönüş: servisleri durdur, bağlantıyı eski sürüme çevir, göç çalıştıysa DB'yi anlık kopyadan al.
 * Servisleri başlatmak çağıranın işi (`start` true ise burada).
 * @param {string} root @param {cv.Journal} journal @param {Ops} ops @param {{ stop?: boolean, start?: boolean, reason: string }} o
 */
export function rollBack(root, journal, ops, o) {
  const p = cv.corePaths(root);
  cv.writeJournal(root, { ...journal, phase: "rolling-back", error: o.reason });
  if (o.stop) {
    try {
      ops.stopServices(join(p.core, journal.to));
    } catch (e) {
      ops.log(`stop during rollback failed: ${/** @type {Error} */ (e).message}`);
    }
  }
  const fromDir = join(p.core, journal.from);
  const target = cv.linkTarget(p.system);
  if (!target || resolve(target).toLowerCase() !== fromDir.toLowerCase())
    ops.setJunction(p.system, fromDir);
  let dbRestored = false;
  const snap = journal.snapshot;
  if (snap?.db && existsSync(snap.db)) {
    const now = ops.migrationCount();
    if (now !== null && now !== snap.migrations) {
      ops.restoreDb(snap.db, snap.dir);
      dbRestored = true;
    }
  }
  let started = true;
  if (o.start) {
    try {
      ops.startServices();
    } catch (e) {
      started = false;
      ops.log(`old version did not start: ${/** @type {Error} */ (e).message}`);
    }
  }
  const state = cv.readState(root);
  cv.writeState(root, {
    ...state,
    current: journal.from,
    history: [
      ...state.history,
      {
        version: journal.to,
        from: journal.from,
        at: new Date().toISOString(),
        result: "rolled-back",
      },
    ],
  });
  cv.writeJournal(root, { ...journal, phase: started ? "rolled-back" : "failed", error: o.reason });
  return { dbRestored, started };
}

/**
 * @param {{ root: string, to?: string | null, rollback?: boolean, channel?: "stable" | "beta", simulate?: string | null,
 *   alive?: (pid: number) => boolean }} opts
 * @param {Ops} ops
 */
export function runUpdate(opts, ops) {
  const root = resolve(opts.root);
  const p = cv.corePaths(root);
  const alive = opts.alive ?? cv.processAlive;
  if (!cv.isCoreLayout(root)) return { result: "no-layout" };
  if (!acquireLock(p.lock, alive)) return { result: "busy" };
  let crashed = false;
  try {
    // Önceki yarım güncelleme önce temizlenir (servisler çalışıyor olabilir: durdur/başlat ile).
    const pending = cv.readJournal(root);
    if (cv.isAbandoned(pending, alive)) recover({ root, restart: true, alive }, ops);

    const from = /** @type {string} */ (cv.currentVersion(root));
    const state = cv.readState(root);
    const to = opts.rollback
      ? (opts.to ?? state.previous)
      : (opts.to ?? cv.newestVerified(root, cv.availableVersions(root, opts.channel), from));
    if (!to) return { result: opts.rollback ? "no-previous" : "up-to-date" };
    // Bütünlük güncellemeden önce de denetlenir (kayda geçer; güncellemeyi durdurmaz: yeni sürüm temiz kurulur).
    try {
      const integ = cv.checkIntegrity(root, { signature: false });
      if (integ.state === "modified")
        ops.log(`active ${from} differs from its tag: ${integ.changed.slice(0, 10).join(", ")}`);
    } catch (e) {
      ops.log(`integrity check failed: ${/** @type {Error} */ (e).message}`);
    }
    // Doğrulanan commit saklanır: hazırlık ve sağlık denetimi etiket adına değil buna bakar.
    /** @type {string | null} */
    let verified = null;
    const check = cv.verifyTarget({
      current: from,
      target: to,
      allowDowngrade: !!opts.rollback,
      verifySignature: (t) => {
        const sig = cv.verifyTag(root, t);
        verified = sig.ok ? (sig.commit ?? null) : null;
        return sig;
      },
    });
    if (check.ok && !verified)
      return { result: "rejected", reason: `${to} signature: no verified commit` };
    if (!check.ok) {
      ops.record("basarisiz", `Sürüm ${to} kurulmadı: ${check.reason}`, from);
      return { result: "rejected", reason: check.reason };
    }
    /** @type {cv.Journal} */
    let journal = {
      id: `${stamp()}-${to}`,
      kind: opts.rollback ? "rollback" : "update",
      from,
      to,
      phase: "preparing",
      pid: process.pid,
      startedAt: new Date().toISOString(),
      snapshot: null,
      error: null,
    };
    const step = (/** @type {string} */ phase, extra = {}) => {
      journal = { ...journal, ...extra, phase };
      cv.writeJournal(root, journal);
      ops.log(`${journal.kind} ${from} -> ${to}: ${phase}`);
    };
    step("preparing");
    ops.record("suruyor", `Mensyn ${to} hazırlanıyor; ${from} çalışmaya devam ediyor`, from);

    // 1. Hazırlık: eski sürüm çalışırken. Hata verirse hiçbir şey durmaz.
    let dir;
    try {
      if (opts.simulate === "prepare-fail") throw new Error("simulated build error");
      dir = prepareVersion(root, to, ops, /** @type {string} */ (verified));
      step("prepared");
      // 2. Anlık kopya: DB + config (setup.json, .env).
      const snapDir = join(p.backups, `update-${to}-${stamp()}`);
      if (opts.simulate === "disk-full")
        throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
      mkdirSync(snapDir, { recursive: true });
      const dbFile = join(snapDir, "workspace.db");
      const migrations = ops.snapshotDb(dbFile);
      const config = join(dataFolder(root), "config");
      if (existsSync(config)) cpSync(config, join(snapDir, "config"), { recursive: true });
      step("snapshot", {
        snapshot: { dir: snapDir, db: migrations === null ? null : dbFile, migrations },
      });
    } catch (e) {
      const msg = /** @type {Error} */ (e).message.split("\n")[0];
      step("failed", { error: msg });
      ops.record(
        "basarisiz",
        `Mensyn ${to} hazırlanamadı (${msg}); ${from} çalışmaya devam ediyor.`,
        from,
      );
      return { result: "prepare-failed", reason: msg };
    }

    // 3. Durdur ve çevir. Buradan sonra hata: geri dönüş.
    const teamFile = join(readEnvSafe(root).logDir, "team-before.json");
    try {
      step("stopping");
      ops.teamSnapshot(teamFile);
      ops.stopServices(join(p.core, from));
      step("switching");
      if (opts.simulate === "crash-before-switch") throw new SimulatedCrash("crash before switch");
      ops.setJunction(p.system, dir);
      step("switched");
      if (opts.simulate === "crash-after-switch") throw new SimulatedCrash("crash after switch");
      step("starting");
      ops.startServices();
      if (opts.simulate === "health") throw new Error("simulated health error");
      step("checking");
      ops.health(/** @type {string} */ (verified));
      ops.teamCheck(teamFile);
    } catch (e) {
      if (e instanceof SimulatedCrash) {
        crashed = true;
        throw e;
      }
      const msg = /** @type {Error} */ (e).message.split("\n")[0];
      const switched = !["stopping"].includes(journal.phase);
      const r = rollBack(root, journal, ops, { stop: switched, start: true, reason: msg });
      const db = r.dbRestored ? " Veritabanı güncelleme öncesine döndü." : "";
      if (r.started)
        ops.record(
          "geri_alindi",
          `Mensyn ${to} sağlık kontrolünden geçmedi (${msg}); ${from} sürümüne dönüldü.${db}`,
          from,
        );
      else
        ops.record(
          "basarisiz",
          `Mensyn ${to} geçmedi ve ${from} de açılamadı (${msg}). Elle müdahale gerekli.`,
          from,
        );
      return { result: "rolled-back", reason: msg, dbRestored: r.dbRestored };
    }

    // 4. Başarılı: önceki sürüm bir sürüm daha tutulur, daha eskiler kaldırılır. Güvenilen imzacılar
    // yeni sürümün listesine geçer (anahtar değişimi: yeni liste eski anahtarla imzalı etiketten geldi).
    const signers = cv.signersAt(root, to);
    if (signers && /\bssh-/.test(signers)) cv.pinSigners(root, signers);
    cv.writeState(root, {
      current: to,
      previous: from,
      history: [
        ...state.history,
        { version: to, from, at: new Date().toISOString(), result: "done" },
      ],
    });
    step("done");
    ops.record("basarili", `Mensyn ${to} çalışıyor; sağlık ve ekip kontrolü geçti`, to);
    for (const v of cv.versionsToPrune(cv.installedVersions(root), [to, from])) {
      try {
        cv.removeVersionFolder(root, v);
        ops.log(`removed old version ${v}`);
      } catch (e) {
        ops.log(`could not remove ${v}: ${/** @type {Error} */ (e).message}`);
      }
    }
    return { result: "done", from, to };
  } finally {
    // Benzetilen çökmede kilit de kalır (ölmüş süreç gibi); sıradaki onu devralır.
    if (!crashed) rmSync(p.lock, { force: true });
  }
}

/** @param {string} root */
function readEnvSafe(root) {
  try {
    return readEnv(root);
  } catch {
    return {
      values: {},
      logDir: join(dataFolder(resolve(root)), "logs"),
      dbPath: null,
      webPort: 4100,
      testMode: false,
    };
  }
}

/**
 * Yarıda kalmış güncellemeyi kapatır. Bağlantı çevrilmeden kesildiyse yalnız işaretler; çevrildiyse eski
 * sürüme döner. restart: servisler çalışıyorsa (koordinatör çağırdı) önce durdurur, sonra başlatır.
 * @param {{ root: string, restart?: boolean, alive?: (pid: number) => boolean }} opts @param {Ops} ops
 * @returns {{ action: "none" | "aborted" | "rolled-back", junctionChanged: boolean }}
 */
export function recover(opts, ops) {
  const root = resolve(opts.root);
  const journal = cv.readJournal(root);
  if (!cv.isAbandoned(journal, opts.alive)) return { action: "none", junctionChanged: false };
  const j = /** @type {cv.Journal} */ (journal);
  if (cv.PRE_SWITCH_PHASES.includes(j.phase)) {
    cv.writeJournal(root, { ...j, phase: "failed", error: `interrupted at ${j.phase}` });
    ops.record(
      "basarisiz",
      `Mensyn ${j.to} güncellemesi yarıda kesildi; sürüm değişmedi (${j.from}).`,
      j.from,
    );
    if (opts.restart && j.phase === "stopping") ops.startServices();
    return { action: "aborted", junctionChanged: false };
  }
  const p = cv.corePaths(root);
  const before = cv.linkTarget(p.system);
  const r = rollBack(root, j, ops, {
    stop: !!opts.restart,
    start: !!opts.restart,
    reason: `interrupted at ${j.phase}`,
  });
  const after = cv.linkTarget(p.system);
  const db = r.dbRestored ? " Veritabanı güncelleme öncesine döndü." : "";
  ops.record(
    "geri_alindi",
    `Mensyn ${j.to} güncellemesi yarıda kesildi; ${j.from} sürümüne dönüldü.${db}`,
    j.from,
  );
  return {
    action: "rolled-back",
    junctionChanged: (before ?? "").toLowerCase() !== (after ?? "").toLowerCase(),
  };
}

/** Arayüz ve koordinatör için durum. @param {string} root */
export function status(root) {
  const r = resolve(root);
  if (!cv.isCoreLayout(r)) return { layout: false };
  const current = cv.currentVersion(r);
  let available = [];
  try {
    available = cv.availableVersions(r);
  } catch {
    // yalın klon yoksa ya da bozuksa: yalnız kurulu durum
  }
  const state = cv.readState(r);
  return {
    layout: true,
    current,
    previous:
      state.previous && cv.installedVersions(r).includes(state.previous) ? state.previous : null,
    newest: cv.newestVerified(r, available, current),
    installed: cv.installedVersions(r),
    journal: cv.readJournal(r),
  };
}

/**
 * "Temiz sürüme dön": etkin sürüm klasörü etiketten farklıysa servisler durur, klasör etikete döner (yeni
 * dosyalar silinir; node_modules ve derleme kalır), değişiklik derlemeyi etkiliyorsa yeniden derlenir/kurulur,
 * dosyalar yeniden salt okunur olur, servisler açılır ve sağlık denetlenir.
 * @param {{ root: string, alive?: (pid: number) => boolean }} opts @param {Ops} ops
 */
export function restore(opts, ops) {
  const root = resolve(opts.root);
  const p = cv.corePaths(root);
  if (!cv.isCoreLayout(root)) return { result: "no-layout" };
  if (!acquireLock(p.lock, opts.alive ?? cv.processAlive)) return { result: "busy" };
  try {
    const tag = /** @type {string} */ (cv.currentVersion(root));
    const dir = join(p.core, tag);
    // Klasör etiketin şimdiki yerine değil, imzası doğrulanan commit'e döner (zorla taşınmış etiket imzasız
    // kodu açamaz).
    const sig = cv.verifyTag(root, tag);
    if (!sig.ok || !sig.commit) {
      ops.record(
        "basarisiz",
        `Çekirdek temiz sürüme döndürülemedi (imza: ${sig.reason ?? "yok"}).`,
        tag,
      );
      return {
        result: "failed",
        reason: `${tag} signature: ${sig.reason ?? "no verified commit"}`,
        version: tag,
      };
    }
    const commit = sig.commit;
    const before = cv.folderChanges(root, tag, commit);
    if (before.clean) {
      cv.setTrackedReadOnly(dir, true);
      return { result: "clean", version: tag };
    }
    ops.log(`restore ${tag}: ${before.changed.join(", ")}`);
    ops.record("suruyor", `Çekirdek temiz ${tag} sürümüne döndürülüyor`, tag);
    const needsInstall = before.changed.some((f) => /(^|\/)package(-lock)?\.json$/.test(f));
    const needsBuild = before.changed.some((f) => !/\.md$/i.test(f));
    let started = false;
    try {
      ops.stopServices(dir);
      cv.resetFolder(root, tag, commit);
      if (needsInstall) ops.install(dir);
      if (needsBuild) ops.build(dir);
      cv.setTrackedReadOnly(dir, true);
      const after = cv.folderChanges(root, tag, commit);
      if (!after.clean) throw new Error(`still differs: ${after.changed.slice(0, 5).join(", ")}`);
      ops.startServices();
      started = true;
      ops.health(commit);
    } catch (e) {
      const msg = /** @type {Error} */ (e).message.split("\n")[0];
      if (!started) {
        try {
          ops.startServices();
        } catch (e2) {
          ops.log(`start after failed restore: ${/** @type {Error} */ (e2).message}`);
        }
      }
      ops.record("basarisiz", `Çekirdek temiz sürüme döndürülemedi (${msg}).`, tag);
      return { result: "failed", reason: msg, version: tag };
    }
    ops.record(
      "basarili",
      `Çekirdek temiz ${tag} sürümüne döndü (${before.changed.length} dosya)`,
      tag,
    );
    return { result: "restored", version: tag, changed: before.changed };
  } finally {
    rmSync(p.lock, { force: true });
  }
}

/**
 * Var olan kökü sürüm klasörü düzenine alır (yeni kurulum ve deneme kökü). `system` gerçek klasörse
 * dokunulmaz: --move-existing ile `system.pre-core-<zaman>` adıyla kenara alınır (silinmez).
 * @param {{ root: string, upstream: string, tag: string, skipInstall?: boolean, moveExisting?: boolean }} o @param {Ops} ops
 */
export function adopt(o, ops) {
  const root = resolve(o.root);
  const p = cv.corePaths(root);
  mkdirSync(p.core, { recursive: true });
  if (!existsSync(p.repo))
    run("git", ["clone", "--bare", o.upstream, p.repo], { timeout: 30 * 60_000 });
  cv.fetchTags(root);
  // İlk kurulum: güvenilen imzacılar etiketin kendi listesinden (kaynak: ana depo), etiket bu listeyle
  // doğrulanmalı. Sonraki her etiket bu kopyayla doğrulanır.
  const signers = cv.signersAt(root, o.tag);
  if (!signers || !/\bssh-/.test(signers))
    throw new Error(`${o.tag} has no ${cv.SIGNERS_FILE}; refusing an unsigned install`);
  cv.pinSigners(root, signers);
  const sig = cv.verifyTag(root, o.tag);
  if (!sig.ok) {
    rmSync(cv.trustedSignersPath(root), { force: true });
    throw new Error(`${o.tag} signature: ${sig.reason}`);
  }
  const dir = cv.addVersionFolder(root, o.tag, sig.commit);
  if (!o.skipInstall) {
    if (!existsSync(join(dir, "node_modules"))) ops.install(dir);
    if (!buildReady(dir)) ops.build(dir);
  }
  cv.setTrackedReadOnly(dir, true);
  if (existsSync(p.system) && !cv.linkTarget(p.system)) {
    if (!o.moveExisting)
      throw new Error(`${p.system} is a real folder; pass --move-existing to set it aside`);
    renameSync(p.system, `${p.system}.pre-core-${stamp()}`);
  }
  ops.setJunction(p.system, dir);
  cv.writeState(root, {
    current: o.tag,
    previous: null,
    history: [{ version: o.tag, from: null, at: new Date().toISOString(), result: "adopted" }],
  });
  return { current: o.tag };
}

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = { _: argv[0] ?? "" };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

if (isMainModule(import.meta.url)) {
  const a = parseArgs(process.argv.slice(2));
  const root = String(a.root ?? resolve(HERE, "..", ".."));
  const ops = defaultOps(root);
  try {
    if (a._ === "update") {
      const r = runUpdate(
        {
          root,
          to: a.to ? String(a.to) : null,
          rollback: !!a.rollback,
          simulate: a.simulate ? String(a.simulate) : null,
        },
        ops,
      );
      console.log(JSON.stringify(r));
      process.exit(r.result === "done" || r.result === "up-to-date" ? 0 : 1);
    } else if (a._ === "recover") {
      const r = recover({ root, restart: !!a.restart }, ops);
      console.log(JSON.stringify(r));
      process.exit(r.junctionChanged ? 10 : 0);
    } else if (a._ === "prepare") {
      if (!a.to) throw new Error("prepare needs --to");
      // Hazırlık da paket kurar ve derler (etiketin kodunu çalıştırır): önce imza.
      const sig = cv.verifyTag(root, String(a.to));
      if (!sig.ok || !sig.commit)
        throw new Error(`${a.to} signature: ${sig.reason ?? "no verified commit"}`);
      console.log(
        JSON.stringify({ prepared: prepareVersion(root, String(a.to), ops, sig.commit) }),
      );
    } else if (a._ === "status") {
      console.log(JSON.stringify(status(root)));
    } else if (a._ === "fetch") {
      cv.fetchTags(root);
      console.log(JSON.stringify(status(root)));
    } else if (a._ === "integrity") {
      console.log(JSON.stringify(cv.checkIntegrity(root)));
    } else if (a._ === "restore") {
      const r = restore({ root }, ops);
      console.log(JSON.stringify(r));
      process.exit(r.result === "restored" || r.result === "clean" ? 0 : 1);
    } else if (a._ === "adopt") {
      if (!a.upstream || !a.tag) throw new Error("adopt needs --upstream and --tag");
      console.log(
        JSON.stringify(
          adopt(
            {
              root,
              upstream: String(a.upstream),
              tag: String(a.tag),
              skipInstall: !!a["skip-install"],
              moveExisting: !!a["move-existing"],
            },
            ops,
          ),
        ),
      );
    } else {
      console.error(
        "usage: core-update.mjs update|recover|status|fetch|prepare|adopt|integrity|restore --root <kök>",
      );
      process.exit(2);
    }
  } catch (e) {
    if (e instanceof SimulatedCrash) {
      ops.log(`simulated crash: ${e.message}`);
      process.exit(137);
    }
    ops.log(`error: ${/** @type {Error} */ (e).stack ?? e}`);
    console.error(/** @type {Error} */ (e).message);
    process.exit(1);
  }
}
