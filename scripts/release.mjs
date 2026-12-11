// "Sürüm çıkar" (Mensyn, yalnız ana depo kurulumu): tek adımda yeni sürüm. Sırası:
//   1. kök package.json sürümü = etiket (main'e commit)
//   2. main'in açık dışa aktarımı + kişisel iz taraması (scripts/temiz-kurulum/export.mjs; iz varsa durur)
//   3. yayın deposunda (açık, geçmişli depo) önceki sürümün üstüne commit, "Surum-notu:" satırlarıyla
//   2b. dışa aktarılan ağacın kopyasında CI'daki typecheck + lint (checkExport; düşerse etiket yok)
//   4. yayın deposunda SSH imzalı etiket + depodaki allowed_signers ile doğrulama; sistem main'ine aynı etiket
// Kullanıcı kurulumları yalnız `allowed_signers`taki anahtarla imzalı etiketi kurar (core-version.mjs).
// GitHub'a gönderme (git push) bu betikte YOK: Level 2, Yöneticinin onayıyla elle; betik komutları yazar.
//
//   node release.mjs status  [--root <kök>] [--publish-repo <depo>]       son sürüm, önerilen numaralar, notlar
//   node release.mjs cut     --version vX.Y.Z --yes [--root] [--publish-repo] [--terms <dosya>]
//   npm run release -- --version vX.Y.Z                                      (= cut --yes)
//   node release.mjs keygen  [--backup <klasör>]                            imza anahtarı yoksa üretir
// Anahtar: MENSYN_RELEASE_KEY ya da ~/.ssh/mensyn-release; principal "release@mensyn" (kişisel veri değil).
// Yayın deposu: --publish-repo, MENSYN_PUBLISH_REPO, yoksa <veri>\archive\mensyn-release\repo.
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareVersions,
  parseVersion,
  SIGNERS_FILE,
  verifyTagSignature,
  VERSION_TAG,
} from "../packages/shared/src/core-version.mjs";
import { installKind, releaseKey, releaseKeyPath } from "../packages/shared/src/install-kind.mjs";
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { placeResolve } from "../packages/shared/src/yerlesim.mjs";
import { defaultRoot, git, tryGit } from "./mensyn-common.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PRINCIPAL = "release@mensyn";
/** Yayın commit'lerinin yazarı (export.mjs ile aynı): sahibin git kimliği açık depoya girmez. */
export const RELEASE_AUTHOR = Object.freeze({ name: "Mensyn", email: "workspace@localhost" });
/** Yayın deposunun uzak adresi yoksa gösterilen adres (installer/build.mjs UPSTREAM ile aynı). */
export const PUBLIC_REPO = "https://github.com/LostGate/mensyn.git";

/** @param {string} root */
const checkout = (root) => join(resolve(root), "system");

/** @param {string} v @param {"patch" | "minor" | "major" | "beta"} part @returns {string | null} */
export function bump(v, part) {
  const p = parseVersion(v) ?? { major: 0, minor: 0, patch: 0, beta: null };
  if (part === "beta")
    return p.beta !== null ? `v${p.major}.${p.minor}.${p.patch}-beta.${p.beta + 1}` : null;
  if (part === "major") return `v${p.major + 1}.0.0`;
  if (part === "minor") return `v${p.major}.${p.minor + 1}.0`;
  return p.beta !== null
    ? `v${p.major}.${p.minor}.${p.patch}`
    : `v${p.major}.${p.minor}.${p.patch + 1}`;
}

/** Kararlı ve beta sürüm etiketleri, eskiden yeniye. @param {string} dir */
export function versionTags(dir) {
  return git(["tag", "--list", "v*"], dir)
    .split(/\r?\n/)
    .filter((t) => VERSION_TAG.test(t))
    .sort(compareVersions);
}

/**
 * Yayın deposunun yolu (var olması gerekmez).
 * @param {string} root @param {string | undefined} [explicit] @param {NodeJS.ProcessEnv} [env]
 */
export function publishRepoPath(root, explicit, env = process.env) {
  return resolve(
    explicit ||
      env.MENSYN_PUBLISH_REPO ||
      join(placeResolve(resolve(root), "veri", "arsiv"), "mensyn-release", "repo"),
  );
}

/** @param {string} dir */
const isRepo = (dir) => existsSync(join(dir, ".git"));

/**
 * Son sürümden bu yana main'deki commit gövdeleri. Sistem deposunda o etiket varsa aralık oradan; yoksa
 * (ör. yayın deposunda elle çıkmış ilk sürüm) yayın deposundaki etiketin tarihinden sonrası.
 * @param {string} dir @param {string | null} last @param {string | null} publish
 */
function bodiesSince(dir, last, publish) {
  let args = ["log", "--format=%B%x00", "main"];
  if (last && tryGit(["rev-parse", "--verify", "-q", `refs/tags/${last}`], dir).ok)
    args = ["log", "--format=%B%x00", `${last}..main`];
  else if (last && publish) {
    const date = tryGit(
      ["for-each-ref", "--format=%(creatordate:iso-strict)", `refs/tags/${last}`],
      publish,
    );
    if (date.ok && date.out) args = ["log", "--format=%B%x00", `--since=${date.out}`, "main"];
  }
  return git(args, dir)
    .split("\0")
    .map((b) => b.trim())
    .filter(Boolean);
}

/**
 * @param {string} root
 * @param {{ publishRepo?: string, env?: NodeJS.ProcessEnv }} [o]
 */
export function status(root, o = {}) {
  const dir = checkout(root);
  const kind = installKind(root, { env: o.env });
  const publish = publishRepoPath(root, o.publishRepo, o.env);
  const hasPublish = isRepo(publish);
  const tags = [
    ...new Set([...versionTags(dir), ...(hasPublish ? versionTags(publish) : [])]),
  ].sort(compareVersions);
  const last = tags.at(-1) ?? null;
  const bodies = bodiesSince(dir, last, hasPublish ? publish : null);
  const notes = [];
  let withoutNotes = 0;
  for (const b of bodies) {
    const n = [...b.matchAll(/^Surum-notu:\s*(.+)$/gim)].map((m) => m[1].trim());
    if (n.length) notes.push(...n);
    else withoutNotes++;
  }
  const from = last ?? "v0.0.0";
  return {
    kind,
    last,
    head: git(["rev-parse", "main"], dir),
    commits: bodies.length,
    notes: [...new Set(notes)],
    withoutNotes,
    suggest: {
      beta: bump(from, "beta"),
      patch: /** @type {string} */ (bump(from, "patch")),
      minor: /** @type {string} */ (bump(from, "minor")),
      major: /** @type {string} */ (bump(from, "major")),
    },
    key: releaseKey(dir, o.env) ? true : false,
    publish: { repo: publish, ready: hasPublish },
  };
}

/**
 * Etiketten önce kök package.json (ve package-lock.json kök kaydı) sürümünü etiketle aynı yapar ve main'e
 * commitler; Ayarlar > Sürüm ve SDK istemci etiketi bu sürümü okur. Zaten aynıysa ya da dosya yoksa
 * dokunmaz. main çıkışta olmalı ve iki dosyada commitlenmemiş değişiklik olmamalı.
 * @param {string} dir @param {string} tag @returns {string | null} yazılan sürüm ya da null
 */
export function syncPackageVersion(dir, tag) {
  const pkgFile = join(dir, "package.json");
  if (!existsSync(pkgFile)) return null;
  const version = tag.replace(/^v/, "");
  const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
  if (pkg.version === version) return null;
  const head = tryGit(["symbolic-ref", "--short", "HEAD"], dir);
  if (!head.ok || head.out !== "main")
    throw new Error("check out main in the system folder before cutting a release");
  if (git(["status", "--porcelain", "--", "package.json", "package-lock.json"], dir))
    throw new Error("package.json or package-lock.json has uncommitted changes");
  const files = ["package.json"];
  writeFileSync(pkgFile, `${JSON.stringify({ ...pkg, version }, null, 2)}\n`);
  const lockFile = join(dir, "package-lock.json");
  if (existsSync(lockFile)) {
    const lock = JSON.parse(readFileSync(lockFile, "utf8"));
    lock.version = version;
    if (lock.packages?.[""]) lock.packages[""].version = version;
    writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
    files.push("package-lock.json");
  }
  git(["add", "--", ...files], dir);
  git(["commit", "-q", "-m", `Set version to ${version}`, "--", ...files], dir);
  return version;
}

/** @param {string} key @param {string} tag @param {string} message @param {string} ref @param {string} dir */
function signedTag(key, tag, message, ref, dir) {
  git(
    [
      "-c",
      "gpg.format=ssh",
      "-c",
      `user.signingkey=${key.replace(/\\/g, "/")}`,
      "tag",
      "-s",
      tag,
      "-m",
      message,
      ref,
    ],
    dir,
  );
}

/**
 * Açık dışa aktarım (export.mjs, sürümü çıkan deponun kendi kopyası). İz bulunursa ya da betik düşerse hata.
 * @param {{ dir: string, ref: string, out: string, terms?: string, env?: NodeJS.ProcessEnv }} o @returns {{ tree: string, report: string }}
 */
export function exportOpen(o) {
  const script = join(o.dir, "scripts", "temiz-kurulum", "export.mjs");
  const args = [
    script,
    "--ref",
    o.ref,
    "--cikti",
    o.out,
    ...(o.terms ? ["--terimler", o.terms] : []),
  ];
  const r = spawnSync(process.execPath, args, {
    cwd: o.dir,
    env: o.env ?? process.env,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  const report = join(o.out, "iz-taramasi.md");
  if (r.status !== 0) {
    const why = `${r.stderr ?? ""}${r.stdout ?? ""}`.trim().split(/\r?\n/).filter(Boolean).at(-1);
    throw new Error(`open export stopped: ${why ?? `exit ${r.status}`} (report: ${report})`);
  }
  return { tree: join(o.out, "system"), report };
}

/** Dışa aktarılan ağaçta CI ile aynı denetimler (.github/workflows/ci.yml: Typecheck, Lint). */
export const EXPORT_CHECKS = Object.freeze([
  { name: "typecheck", args: ["scripts/typecheck-parallel.mjs"] },
  { name: "lint", args: ["node_modules/eslint/bin/eslint.js", "."] },
]);

/**
 * Kopyaya node_modules: kaynak checkout'unkine bağlantılar (junction), ama @workspace/* kopyanın kendi
 * paketlerine; yoksa denetim dışa aktarılan değil kaynak kodu derlerdi. Kurulum (npm ci) gerekmez.
 * @param {string} source kaynak checkout @param {string} copy @returns {string[]} kurulan bağlantılar
 */
function linkModules(source, copy) {
  const from = join(source, "node_modules");
  if (!existsSync(from))
    throw new Error(`no node_modules in ${source}; run npm install there first`);
  const to = join(copy, "node_modules");
  mkdirSync(to, { recursive: true });
  /** @type {string[]} */
  const links = [];
  const link = (/** @type {string} */ target, /** @type {string} */ path) => {
    symlinkSync(target, path, "junction");
    links.push(path);
  };
  for (const name of readdirSync(from)) {
    if (name.startsWith(".") && name !== ".bin") continue; // önbellek ve kilitler paylaşılmaz
    if (name !== "@workspace") {
      link(join(from, name), join(to, name));
      continue;
    }
    mkdirSync(join(to, name));
    for (const pkg of readdirSync(join(from, name))) {
      const target = resolve(join(from, name), readlinkSync(join(from, name, pkg)));
      const inSource = relative(source, target);
      if (inSource.startsWith("..")) throw new Error(`@workspace/${pkg} is outside ${source}`);
      link(join(copy, inSource), join(to, name, pkg));
    }
  }
  return links;
}

/**
 * Dışa aktarılan ağacı CI gibi denetler; ilk açık betada temizleyici tırnaksız bir nesne anahtarını geçersiz
 * TS'e çevirmiş, açık depodaki CI typecheck'te düşmüştü (2026-12-11). Yayınlanacak ağaca dokunmaz: bir
 * kopyada çalışır, çıktı `<out>/denetim-<ad>.log`, kopya sonunda silinir. Biri düşerse hata.
 * @param {{ tree: string, source: string, out: string, env?: NodeJS.ProcessEnv,
 *   progress?: (s: string) => void, checks?: ReadonlyArray<{ name: string, args: string[] }> }} o
 */
export function checkExport(o) {
  const say = o.progress ?? (() => {});
  const copy = join(o.out, "denetim");
  rmSync(copy, { recursive: true, force: true });
  cpSync(o.tree, copy, {
    recursive: true,
    filter: (p) => relative(o.tree, p).split(/[\\/]/)[0] !== ".git",
  });
  /** @type {string[]} */
  let links = [];
  try {
    links = linkModules(o.source, copy);
    const env = { ...(o.env ?? process.env) };
    delete env.TYPECHECK_ROOT;
    delete env.TYPECHECK_KOK;
    for (const c of o.checks ?? EXPORT_CHECKS) {
      say(`checking the export: ${c.name}`);
      const r = spawnSync(process.execPath, c.args, {
        cwd: copy,
        env,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
      });
      const log = join(o.out, `denetim-${c.name}.log`);
      writeFileSync(log, [r.stdout, r.stderr, r.error?.message].filter(Boolean).join("\n"));
      if (r.status !== 0)
        throw new Error(`the open export fails ${c.name} (exit ${r.status}); see ${log}`);
    }
  } finally {
    // Önce bağlantılar: silme kaynak checkout'un node_modules'üne inmesin.
    for (const l of links.reverse()) unlinkSync(l);
    rmSync(copy, { recursive: true, force: true });
  }
}

/**
 * Dışa aktarılan ağacı yayın deposunda HEAD'in üstüne tek commit yapar (geçici index; depo çalışma ağacı
 * fast-forward ile güncellenir). Değişiklik yoksa hata.
 * @param {string} publish @param {string} tree @param {string} message @returns {string} yeni commit
 */
export function commitTree(publish, tree, message) {
  const tmp = mkdtempSync(join(tmpdir(), "mensyn-yayin-"));
  const env = {
    ...process.env,
    GIT_INDEX_FILE: join(tmp, "index"),
    GIT_AUTHOR_NAME: RELEASE_AUTHOR.name,
    GIT_AUTHOR_EMAIL: RELEASE_AUTHOR.email,
    GIT_COMMITTER_NAME: RELEASE_AUTHOR.name,
    GIT_COMMITTER_EMAIL: RELEASE_AUTHOR.email,
  };
  /** @param {string[]} a @param {string} [input] */
  const g = (a, input) =>
    execFileSync("git", a, {
      cwd: publish,
      env,
      encoding: "utf8",
      windowsHide: true,
      input,
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
  try {
    g(["--work-tree", tree, "add", "-A"]);
    const treeId = g(["write-tree"]);
    const head = g(["rev-parse", "HEAD"]);
    if (treeId === g(["rev-parse", "HEAD^{tree}"]))
      throw new Error("the open export is the same as the last release; nothing to release");
    const commit = g(["commit-tree", treeId, "-p", head, "-F", "-"], `${message}\n`);
    git(["merge", "-q", "--ff-only", commit], publish);
    return commit;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Gönderme ve yayın komutları (yalnız yazılır, çalıştırılmaz). @param {string} publish @param {string} tag */
export function pushCommands(publish, tag) {
  const remote = tryGit(["remote", "get-url", "origin"], publish);
  const q = (/** @type {string} */ s) => (/\s/.test(s) ? `"${s}"` : s);
  const p = q(publish);
  return [
    ...(remote.ok ? [] : [`git -C ${p} remote add origin ${PUBLIC_REPO}`]),
    `git -C ${p} push origin main`,
    `git -C ${p} push origin ${tag}`,
  ];
}

/**
 * Tek adımda sürüm: sürüm commit'i → açık dışa aktarım + iz taraması → yayın deposu commit'i → imzalı
 * etiket (yayın deposu ve sistem main'i). Göndermez; gönderme komutlarını döner.
 * `check`: dışa aktarılan ağacın denetimi (varsayılan checkExport; testler sahte verir).
 * @param {{ root: string, version: string, yes?: boolean, publishRepo?: string, terms?: string,
 *   env?: NodeJS.ProcessEnv, progress?: (s: string) => void,
 *   check?: (o: { tree: string, source: string, out: string, env?: NodeJS.ProcessEnv,
 *     progress?: (s: string) => void }) => void }} o
 */
export function cut(o) {
  if (!o.yes) throw new Error("cutting a release needs the maintainer's approval (--yes)");
  const say = o.progress ?? (() => {});
  const root = resolve(o.root);
  const dir = checkout(root);
  const key = releaseKey(dir, o.env);
  if (!key) throw new Error(`no release key here, or its public key is not in ${SIGNERS_FILE}`);
  const tag = String(o.version ?? "").trim();
  if (!parseVersion(tag)) throw new Error(`not a version: ${tag} (vX.Y.Z or vX.Y.Z-beta.N)`);
  const publish = publishRepoPath(root, o.publishRepo, o.env);
  if (!isRepo(publish))
    throw new Error(`no publish repo at ${publish} (pass --publish-repo or MENSYN_PUBLISH_REPO)`);
  const branch = tryGit(["symbolic-ref", "--short", "HEAD"], publish);
  if (!branch.ok || branch.out !== "main") throw new Error(`check out main in ${publish}`);
  if (git(["status", "--porcelain"], publish))
    throw new Error(`${publish} has uncommitted changes`);
  const tags = [...new Set([...versionTags(dir), ...versionTags(publish)])].sort(compareVersions);
  if (tags.includes(tag)) throw new Error(`${tag} already exists`);
  const last = tags.at(-1);
  if (last && compareVersions(tag, last) <= 0) throw new Error(`${tag} is not newer than ${last}`);

  const versioned = syncPackageVersion(dir, tag);
  const st = status(root, { publishRepo: publish, env: o.env });
  const source = st.head;
  say(`exporting main ${source.slice(0, 8)} and scanning it for personal traces`);
  const out = join(placeResolve(root, "veri", "gecici"), `mensyn-release-${tag}`);
  const exp = exportOpen({ dir, ref: source, out, terms: o.terms, env: o.env });
  (o.check ?? checkExport)({ tree: exp.tree, source: dir, out, env: o.env, progress: say });

  const notes = st.notes;
  const commitMessage = [`Mensyn ${tag}`, "", ...notes.map((n) => `Surum-notu: ${n}`)]
    .join("\n")
    .trim();
  const before = git(["rev-parse", "HEAD"], publish);
  say(`committing the export on top of ${last ?? "the publish repo"}`);
  const commit = commitTree(publish, exp.tree, commitMessage);
  const tagMessage = [`Mensyn ${tag}`, "", ...notes.map((n) => `- ${n}`)].join("\n").trim();
  signedTag(key, tag, tagMessage, commit, publish);
  const sig = verifyTagSignature(publish, tag, join(publish, SIGNERS_FILE));
  if (!sig.ok) {
    tryGit(["tag", "-d", tag], publish);
    tryGit(["reset", "-q", "--keep", before], publish);
    throw new Error(`the new tag did not verify (${sig.reason}); the release was undone`);
  }
  // Sistem deposunda kaynak commit'e aynı etiket: sonraki sürümün notları buradan sayılır.
  signedTag(key, tag, tagMessage, source, dir);
  const push = pushCommands(publish, tag);
  return {
    result: "released",
    tag,
    commit,
    source,
    principal: sig.principal,
    notes,
    publishRepo: publish,
    report: exp.report,
    pushed: false,
    push,
    ...(versioned ? { versionCommitted: versioned } : {}),
  };
}

/**
 * İmza anahtarı (yoksa): ed25519, parolasız (etiket imzası sessiz çalışsın), yalnız bu kullanıcı okur.
 * Yedeği verilen klasöre (ör. <veri>\secrets\mensyn-release) kopyalanır. allowed_signers satırını döner.
 * @param {{ backup?: string, key?: string }} [o]
 */
export function keygen(o = {}) {
  const key = o.key ?? releaseKeyPath();
  let created = false;
  if (!existsSync(key)) {
    mkdirSync(dirname(key), { recursive: true });
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", PRINCIPAL, "-f", key], {
      windowsHide: true,
    });
    created = true;
  }
  const restrict = (/** @type {string} */ f) => {
    if (process.platform !== "win32") return;
    execFileSync("icacls", [f, "/inheritance:r", "/grant:r", `${userInfo().username}:F`], {
      windowsHide: true,
      stdio: "ignore",
    });
  };
  restrict(key);
  if (o.backup) {
    mkdirSync(o.backup, { recursive: true });
    for (const f of [key, `${key}.pub`]) {
      const dest = join(o.backup, f.split(/[\\/]/).pop() ?? "key");
      copyFileSync(f, dest);
      if (!dest.endsWith(".pub")) restrict(dest);
    }
  }
  const pub = readFileSync(`${key}.pub`, "utf8").trim().split(/\s+/).slice(0, 2).join(" ");
  return { key, created, backup: o.backup ?? null, signer: `${PRINCIPAL} namespaces="git" ${pub}` };
}

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = { _: argv[0] ?? "" };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[a.slice(2)] = true;
    else {
      out[a.slice(2)] = next;
      i++;
    }
  }
  return out;
}

if (isMainModule(import.meta.url)) {
  const a = parseArgs(process.argv.slice(2));
  const root = String(a.root ?? defaultRoot(HERE));
  const str = (/** @type {string} */ k) => (typeof a[k] === "string" ? String(a[k]) : undefined);
  try {
    if (a._ === "status")
      console.log(JSON.stringify(status(root, { publishRepo: str("publish-repo") })));
    else if (a._ === "cut") {
      const r = cut({
        root,
        version: String(a.version ?? ""),
        yes: a.yes === true,
        publishRepo: str("publish-repo"),
        terms: str("terms"),
        progress: (s) => console.error(s),
      });
      // İnsan için stderr'e (arayüz yalnız stdout'un son satırını, JSON'u okur).
      console.error(
        [
          `${r.tag} is ready in ${r.publishRepo} (commit ${r.commit.slice(0, 7)}, signed by ${r.principal}).`,
          `Scan report: ${r.report}`,
          "Nothing was pushed. To publish (needs the maintainer's approval):",
          ...r.push.map((c) => `  ${c}`),
        ].join("\n"),
      );
      console.log(JSON.stringify(r));
    } else if (a._ === "keygen") console.log(JSON.stringify(keygen({ backup: str("backup") })));
    else {
      console.error("usage: release.mjs status|cut|keygen [--root <kök>] [--publish-repo <depo>]");
      process.exit(2);
    }
  } catch (e) {
    console.error(/** @type {Error} */ (e).message);
    process.exit(1);
  }
}
