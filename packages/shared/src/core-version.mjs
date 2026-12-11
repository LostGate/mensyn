// Sürüm klasörü düzeni (Mensyn Aşama 3, plan 3.1/3.4). Kullanıcı kurulumunda çekirdek şöyle durur:
//   <kök>\core\repo.git        ana deponun yalın klonu (yalnız fetch)
//   <kök>\core\v0.4.0          etiketten açılmış sürüm klasörü (worktree), değişmez
//   <kök>\system ──junction──▶ core\v0.4.0
//   <kök>\core\versions.json   etkin ve önceki sürüm, geçmiş
//   <kök>\core\update-journal.json  süren güncellemenin adımı (yarıda kesilirse geri dönüş buradan)
// Geliştirici modunda (`system` gerçek checkout) bu dosya hiçbir şey yapmaz: isCoreLayout yanlış döner.
// Yalnız Node (git ve dosya sistemi); web paketine girmez.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { dataFolder } from "./yerlesim.mjs";

export const CORE_DIR = "core";
export const REPO_DIR = "repo.git";
export const VERSION_TAG = /^v(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/;

/** Bittiğinde dokunulmayan güncelleme adımları. */
export const TERMINAL_PHASES = Object.freeze(["done", "rolled-back", "failed"]);
/** Bu adımlardan birinde kesilirse bağlantı hâlâ eski sürümü gösterir: geri dönüş gerekmez. */
export const PRE_SWITCH_PHASES = Object.freeze(["preparing", "prepared", "snapshot", "stopping"]);

/** @param {string} root */
export function corePaths(root) {
  const r = resolve(root);
  const core = join(r, CORE_DIR);
  return {
    root: r,
    core,
    repo: join(core, REPO_DIR),
    system: join(r, "system"),
    journal: join(core, "update-journal.json"),
    state: join(core, "versions.json"),
    lock: join(core, "update.lock"),
    backups: join(dataFolder(r), "backups"),
  };
}

/**
 * @param {string} tag
 * @returns {{ major: number, minor: number, patch: number, beta: number | null } | null}
 */
export function parseVersion(tag) {
  const m = VERSION_TAG.exec(String(tag ?? "").trim());
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], beta: m[4] === undefined ? null : +m[4] };
}

/** Sıralama: aynı numarada beta, kararlıdan küçük. Geçersiz etiket en küçük. @param {string} a @param {string} b */
export function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (const k of /** @type {const} */ (["major", "minor", "patch"]))
    if (x[k] !== y[k]) return x[k] - y[k];
  if (x.beta === y.beta) return 0;
  if (x.beta === null) return 1;
  if (y.beta === null) return -1;
  return x.beta - y.beta;
}

/** Bağlantının hedefi; bağlantı değilse ya da yoksa null. @param {string} p */
export function linkTarget(p) {
  try {
    if (!lstatSync(p).isSymbolicLink()) return null;
    return resolve(dirname(p), readlinkSync(p));
  } catch {
    return null;
  }
}

const samePath = (/** @type {string} */ a, /** @type {string} */ b) =>
  process.platform === "win32"
    ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
    : resolve(a) === resolve(b);

/** `system` bir bağlantı ve `core\<sürüm>` klasörünü gösteriyor. @param {string} root */
export function isCoreLayout(root) {
  const p = corePaths(root);
  const target = linkTarget(p.system);
  return (
    target !== null && samePath(dirname(target), p.core) && parseVersion(basename(target)) !== null
  );
}

/** Bağlantının gösterdiği sürüm (düzen yoksa null). @param {string} root */
export function currentVersion(root) {
  if (!isCoreLayout(root)) return null;
  return basename(/** @type {string} */ (linkTarget(corePaths(root).system)));
}

/** Diskteki sürüm klasörleri, eskiden yeniye. @param {string} root */
export function installedVersions(root) {
  const { core } = corePaths(root);
  if (!existsSync(core)) return [];
  return readdirSync(core, { withFileTypes: true })
    .filter((e) => e.isDirectory() && parseVersion(e.name))
    .map((e) => e.name)
    .sort(compareVersions);
}

/** @param {string[]} args @param {string} cwd */
export function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Ana depodan etiketleri indirir (dışarı veri göndermez). @param {string} root */
export function fetchTags(root) {
  git(["fetch", "--tags", "--force", "--prune", "origin"], corePaths(root).repo);
}

/**
 * Kurulu sürümün kanalı: beta kurulum beta sürümleri de görür (yoksa beta kullanıcısına yeni beta hiç
 * önerilmez), kararlı kurulum yalnız kararlıları. @param {string | null} current
 * @returns {"stable" | "beta"}
 */
export function channelFor(current) {
  return parseVersion(current ?? "")?.beta != null ? "beta" : "stable";
}

/**
 * Yalın klondaki sürüm etiketleri, eskiden yeniye. Kanal "stable" ise beta etiketleri atlanır; verilmezse
 * etkin sürümün kanalı (channelFor).
 * @param {string} root
 * @param {"stable" | "beta"} [channel]
 */
export function availableVersions(root, channel = channelFor(currentVersion(root))) {
  const out = git(["tag", "--list", "v*"], corePaths(root).repo);
  return out
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter((t) => {
      const v = parseVersion(t);
      return v && (channel === "beta" || v.beta === null);
    })
    .sort(compareVersions);
}

/**
 * Kurulu olandan yeni en son sürüm (yoksa null).
 * @param {string[]} available
 * @param {string | null} current
 */
export function newestAfter(available, current) {
  const last = available.at(-1) ?? null;
  if (!last) return null;
  return !current || compareVersions(last, current) > 0 ? last : null;
}

/**
 * Kurulu olandan yeni, imzası güvenilen anahtarla doğrulanan en son sürüm (imzasız/sahte etiket atlanır).
 * @param {string} root @param {string[]} available @param {string | null} current
 * @param {(tag: string) => { ok: boolean }} [verify]
 */
export function newestVerified(root, available, current, verify = (t) => verifyTag(root, t)) {
  for (let i = available.length - 1; i >= 0; i--) {
    const t = available[i];
    if (current && compareVersions(t, current) <= 0) return null;
    if (verify(t).ok) return t;
  }
  return null;
}

/** @param {string} root @param {string} tag */
export function tagCommit(root, tag) {
  return git(["rev-parse", `${tag}^{commit}`], corePaths(root).repo);
}

/**
 * İki sürüm arasındaki commit gövdeleri (yeniden eskiye); "Surum-notu:" satırları buradan çıkar.
 * @param {string} root @param {string} from @param {string} to
 */
export function releaseBodies(root, from, to) {
  const out = git(["log", "--format=%B%x00", `${from}..${to}`], corePaths(root).repo);
  return out
    .split("\0")
    .map((b) => b.trim())
    .filter(Boolean);
}

/**
 * Hedef sürüm kurulabilir mi: biçim, sürüm küçültme (kullanıcı bilerek seçmedikçe eski sürüm yok) ve
 * imza (verifySignature verilirse; Aşama 2: güvenilen imzacılarla SSH imzalı etiket).
 * @param {{ current: string | null, target: string, allowDowngrade?: boolean,
 *   verifySignature?: (tag: string) => { ok: boolean, reason?: string } }} o
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function verifyTarget({ current, target, allowDowngrade = false, verifySignature }) {
  if (!parseVersion(target)) return { ok: false, reason: `not a version tag: ${target}` };
  if (current && target === current) return { ok: false, reason: `already on ${target}` };
  if (current && compareVersions(target, current) < 0 && !allowDowngrade)
    return { ok: false, reason: `${target} is older than the installed ${current}` };
  if (verifySignature) {
    const sig = verifySignature(target);
    if (!sig.ok) return { ok: false, reason: `${target} signature: ${sig.reason ?? "invalid"}` };
  }
  return { ok: true };
}

// --- İmza (Mensyn Aşama 2) ---------------------------------------------------------------------
// Sürüm etiketleri Yöneticinin SSH anahtarıyla imzalanır; ana depodaki `allowed_signers` güvenilen
// anahtarlardır. Kullanıcı kurulumu bu dosyanın bir kopyasını `core\trusted_signers` olarak tutar
// (ilk kurulumda etiketin içinden; sonra yalnız doğrulanmış güncellemeyle yenilenir): sahte bir etiket
// kendi allowed_signers'ını getirse de eski anahtarlarla doğrulanamaz.
export const SIGNERS_FILE = "allowed_signers";
export const TRUSTED_SIGNERS = "trusted_signers";

/** @param {string} root */
export const trustedSignersPath = (root) => join(corePaths(root).core, TRUSTED_SIGNERS);

/** Etiketin ağacındaki allowed_signers (yoksa null). @param {string} root @param {string} ref */
export function signersAt(root, ref) {
  try {
    return execFileSync("git", ["show", `${ref}:${SIGNERS_FILE}`], {
      cwd: corePaths(root).repo,
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

/**
 * Güvenilen imzacılar dosyası. Yoksa etkin sürümün etiketinden kopyalanır (ilk kurulum: kaynak ana depo).
 * @param {string} root @returns {string | null}
 */
export function trustedSigners(root) {
  const file = trustedSignersPath(root);
  if (existsSync(file)) return file;
  const current = currentVersion(root);
  const text = current ? signersAt(root, current) : null;
  if (!text || !/\bssh-/.test(text)) return null;
  pinSigners(root, text);
  return file;
}

/** @param {string} root @param {string} text */
export function pinSigners(root, text) {
  const file = trustedSignersPath(root);
  mkdirSync(dirname(file), { recursive: true });
  try {
    chmodSync(file, 0o644);
  } catch {
    // ilk yazım
  }
  writeFileSync(file, text);
  try {
    chmodSync(file, 0o444);
  } catch {
    // salt okunur yapılamadıysa da çalışır
  }
}

/**
 * SSH imzalı etiketi doğrular: imza iyi VE imzalayan güvenilen listede (principal eşleşmesi). İmzasız,
 * başka anahtarla imzalı ya da etiket değil (hafif etiket) → ok: false.
 * @param {string} gitDir etiketin bulunduğu depo @param {string} tag @param {string | null} signersFile
 * Etiket önce nesne kimliğine (SHA) sabitlenir, imza o nesnede denetlenir ve doğrulanan commit döner:
 * çağıran checkout'u etiket adıyla değil bu commit'le yapar (arada `fetch --tags --force` etiketi başka
 * yere taşısa da doğrulanmamış kod açılmaz).
 * @returns {{ ok: boolean, reason?: string, principal?: string, commit?: string }}
 */
export function verifyTagSignature(gitDir, tag, signersFile) {
  if (!signersFile || !existsSync(signersFile)) return { ok: false, reason: "no trusted signers" };
  let object;
  try {
    object = tagObject(gitDir, tag);
    if (git(["cat-file", "-t", object], gitDir) !== "tag")
      return { ok: false, reason: "not an annotated tag" };
  } catch {
    return { ok: false, reason: "tag not found" };
  }
  const r = spawnSync(
    "git",
    [
      "-c",
      "gpg.format=ssh",
      "-c",
      `gpg.ssh.allowedSignersFile=${signersFile.replace(/\\/g, "/")}`,
      "-c",
      "gpg.minTrustLevel=fully",
      "verify-tag",
      object,
    ],
    { cwd: gitDir, encoding: "utf8", windowsHide: true },
  );
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const good = /Good "git" signature for (\S+) with/.exec(out);
  if (r.status === 0 && good)
    return {
      ok: true,
      principal: good[1],
      commit: git(["rev-parse", `${object}^{commit}`], gitDir),
    };
  if (/no signature found/i.test(out)) return { ok: false, reason: "unsigned" };
  if (/No principal matched/i.test(out)) return { ok: false, reason: "signed by an untrusted key" };
  return { ok: false, reason: out.trim().split(/\r?\n/).at(-1) || `verify-tag exit ${r.status}` };
}

/** Etiket adının nesne kimliği (önce refs/tags; yoksa verilen değer nesne adı sayılır). */
function tagObject(gitDir, tag) {
  try {
    return git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], gitDir);
  } catch {
    return git(["rev-parse", "--verify", "--quiet", tag], gitDir);
  }
}

/** Kullanıcı kurulumunda etiket imzası (güvenilen imzacılarla). @param {string} root @param {string} tag */
export function verifyTag(root, tag) {
  return verifyTagSignature(corePaths(root).repo, tag, trustedSigners(root));
}

// --- Bütünlük ------------------------------------------------------------------------------------

/**
 * Sürüm klasörü etiketle aynı mı: HEAD etiketin commit'i, git'li dosya değişmemiş, yeni (yok sayılmayan)
 * dosya yok, "assume-unchanged/skip-worktree" ile gizlenmiş dosya yok.
 * @param {string} root @param {string} tag @param {string | null} [commit] beklenen commit (yoksa etiketin şimdiki commit'i)
 * @returns {{ clean: boolean, changed: string[], head: string | null }}
 */
export function folderChanges(root, tag, commit = null) {
  const dir = join(corePaths(root).core, tag);
  if (!existsSync(join(dir, ".git")))
    return { clean: false, changed: ["(version folder missing)"], head: null };
  const changed = [];
  let head = null;
  try {
    head = git(["rev-parse", "HEAD"], dir);
    if (head !== (commit ?? tagCommit(root, tag))) changed.push(`(HEAD is not ${tag})`);
  } catch {
    changed.push("(HEAD unreadable)");
  }
  try {
    for (const line of git(["ls-files", "-v"], dir).split(/\r?\n/)) {
      if (/^([a-z]|S) /.test(line)) changed.push(line.slice(2));
    }
    // git() kırpar; porcelain satırı boşlukla başlayabilir (" M dosya").
    const st = execFileSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], {
      cwd: dir,
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const e of st.split("\0").filter(Boolean)) {
      const f = e.slice(3);
      if (f && !changed.includes(f)) changed.push(f);
    }
  } catch (e) {
    changed.push(`(git status failed: ${/** @type {Error} */ (e).message.split("\n")[0]})`);
  }
  return { clean: changed.length === 0, changed, head };
}

/**
 * Etkin sürümün bütünlüğü (açılışta, güncellemeden önce, saatte bir).
 * state: clean | modified (dosya farkı) | unsigned (dosyalar etiketle aynı, imza doğrulanamadı)
 * @param {string} root @param {{ signature?: boolean }} [o]
 * @returns {{ state: "clean" | "modified" | "unsigned" | "none", version: string | null, changed: string[],
 *   signature: { ok: boolean, reason?: string, principal?: string } | null, checkedAt: string }}
 */
export function checkIntegrity(root, o = {}) {
  const checkedAt = new Date().toISOString();
  const version = currentVersion(root);
  if (!version) return { state: "none", version: null, changed: [], signature: null, checkedAt };
  const signature = o.signature === false ? null : verifyTag(root, version);
  // İmza doğrulandıysa karşılaştırma doğrulanan commit'le (etiket adının şimdiki yeriyle değil).
  const f = folderChanges(root, version, signature?.ok ? (signature.commit ?? null) : null);
  const state = !f.clean ? "modified" : signature && !signature.ok ? "unsigned" : "clean";
  return { state, version, changed: f.changed.slice(0, 50), signature, checkedAt };
}

/**
 * Sürüm klasörünü etikete geri getirir (salt okunur öznitelik ayrıca): gizleme bayrakları kalkar, git'li
 * dosyalar etiketten, yeni dosyalar silinir (yok sayılanlar — node_modules, .next — kalır).
 * @param {string} root @param {string} tag
 */
export function resetFolder(root, tag, commit = tagCommit(root, tag)) {
  const dir = join(corePaths(root).core, tag);
  setTrackedReadOnly(dir, false);
  const flagged = git(["ls-files", "-v"], dir)
    .split(/\r?\n/)
    .filter((l) => /^([a-z]|S) /.test(l))
    .map((l) => l.slice(2));
  if (flagged.length)
    git(["update-index", "--no-assume-unchanged", "--no-skip-worktree", "--", ...flagged], dir);
  git(["reset", "--hard", commit], dir);
  git(["clean", "-fd"], dir);
}

/** @param {string} file */
export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Yarım dosya kalmasın: geçici dosyaya yaz, sonra yerine taşı. @param {string} file @param {unknown} value */
export function writeJsonAtomic(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  renameSync(tmp, file);
}

/**
 * @typedef {{ id: string, kind: "update" | "rollback", from: string, to: string, phase: string,
 *   pid: number, startedAt: string, updatedAt?: string, snapshot?: { dir: string, db: string | null,
 *   migrations: number | null } | null, error?: string | null }} Journal
 */

/** @param {string} root @returns {Journal | null} */
export const readJournal = (root) => readJson(corePaths(root).journal);

/** @param {string} root @param {Journal} journal */
export function writeJournal(root, journal) {
  writeJsonAtomic(corePaths(root).journal, { ...journal, updatedAt: new Date().toISOString() });
}

/**
 * @typedef {{ current: string | null, previous: string | null,
 *   history: { version: string, from: string | null, at: string, result: string }[] }} VersionState
 */

/** @param {string} root @returns {VersionState} */
export function readState(root) {
  const s = readJson(corePaths(root).state);
  return {
    current: s?.current ?? currentVersion(root),
    previous: s?.previous ?? null,
    history: Array.isArray(s?.history) ? s.history : [],
  };
}

/** @param {string} root @param {VersionState} state */
export function writeState(root, state) {
  writeJsonAtomic(corePaths(root).state, { ...state, history: state.history.slice(-20) });
}

/** Süreç yaşıyor mu (izin hatası = yaşıyor). @param {number} pid */
export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return /** @type {NodeJS.ErrnoException} */ (e).code === "EPERM";
  }
}

/**
 * Yarıda kalmış güncelleme: günlük var, son adımda değil ve sahibi süreç ölü.
 * @param {Journal | null} journal
 * @param {(pid: number) => boolean} [alive]
 */
export function isAbandoned(journal, alive = processAlive) {
  return !!journal && !TERMINAL_PHASES.includes(journal.phase) && !alive(journal.pid);
}

/** Sürüm klasöründeki git'li dosyalar. @param {string} dir */
export function trackedFiles(dir) {
  return git(["ls-files", "-z"], dir).split("\0").filter(Boolean);
}

/**
 * Git'li dosyaları salt okunur yapar ya da açar (derleme çıktısı, node_modules dokunulmaz: çalışırken
 * yazılabilir kalmalı). Windows'ta chmod yalnız salt okunur özniteliğini değiştirir.
 * @param {string} dir @param {boolean} readOnly
 * @returns {number} değişen dosya sayısı
 */
export function setTrackedReadOnly(dir, readOnly) {
  let n = 0;
  for (const f of trackedFiles(dir)) {
    try {
      chmodSync(join(dir, f), readOnly ? 0o444 : 0o644);
      n++;
    } catch {
      // silinmiş dosya: bütünlük denetimi yakalar
    }
  }
  return n;
}

/**
 * Etiketten sürüm klasörü açar (varsa dokunmaz). İçerik `commit`ten: doğrulanan commit verilmeli
 * (verilmezse etiket adı kullanılır). @param {string} root @param {string} tag @param {string} [commit]
 */
export function addVersionFolder(root, tag, commit = tag) {
  const p = corePaths(root);
  const dir = join(p.core, tag);
  if (existsSync(join(dir, ".git"))) return dir;
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); // yarım kalmış önceki deneme
  git(["worktree", "prune"], p.repo);
  git(["worktree", "add", "--detach", "--force", dir, commit], p.repo);
  return dir;
}

/** Sürüm klasörünü kaldırır (etkin sürüme asla). @param {string} root @param {string} tag */
export function removeVersionFolder(root, tag) {
  const p = corePaths(root);
  if (tag === currentVersion(root)) throw new Error(`refusing to remove the active version ${tag}`);
  const dir = join(p.core, tag);
  try {
    setTrackedReadOnly(dir, false);
  } catch {
    // bozuk klasör: yine de kaldırılır
  }
  try {
    git(["worktree", "remove", "--force", dir], p.repo);
  } catch {
    rmSync(dir, { recursive: true, force: true });
    git(["worktree", "prune"], p.repo);
  }
}

/**
 * Tutulacaklar dışındaki sürüm klasörleri: etkin + önceki (+ verilen ek) kalır.
 * @param {string[]} installed @param {(string | null)[]} keep
 */
export function versionsToPrune(installed, keep) {
  const k = new Set(keep.filter(Boolean));
  return installed.filter((v) => !k.has(v));
}
