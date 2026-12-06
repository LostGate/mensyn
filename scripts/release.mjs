// "Sürüm çıkar" (Mensyn Aşama 2, yalnız ana depo kurulumu): main'in ucuna SSH imzalı sürüm etiketi.
// Kullanıcı kurulumları yalnız `allowed_signers`taki anahtarla imzalı etiketi kurar (core-version.mjs).
// GitHub'a gönderme (git push --tags) bu betikte YOK: Level 2, Yöneticinin onayıyla elle.
//
//   node release.mjs status  [--root <kök>]                  son sürüm, önerilen numaralar, notlar
//   node release.mjs cut     --version vX.Y.Z --yes [--root]  imzalı etiket + doğrulama (gönderme yok)
//   node release.mjs keygen  [--backup <klasör>]             imza anahtarı yoksa üretir (ücretsiz, yerel)
// Anahtar: MENSYN_RELEASE_KEY ya da ~/.ssh/mensyn-release; principal "release@mensyn" (kişisel veri değil).
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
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
import { defaultRoot, git, tryGit } from "./mensyn-common.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PRINCIPAL = "release@mensyn";

/** @param {string} root */
const checkout = (root) => join(resolve(root), "system");

/** @param {string} v @param {"patch" | "minor" | "major"} part */
export function bump(v, part) {
  const p = parseVersion(v) ?? { major: 0, minor: 0, patch: 0, beta: null };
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

/** @param {string} root */
export function status(root) {
  const dir = checkout(root);
  const kind = installKind(root);
  const tags = versionTags(dir);
  const last = tags.at(-1) ?? null;
  const range = last ? `${last}..main` : "main";
  const bodies = git(["log", "--format=%B%x00", range], dir)
    .split("\0")
    .map((b) => b.trim())
    .filter(Boolean);
  const notes = [];
  let withoutNotes = 0;
  for (const b of bodies) {
    const n = [...b.matchAll(/^Surum-notu:\s*(.+)$/gim)].map((m) => m[1].trim());
    if (n.length) notes.push(...n);
    else withoutNotes++;
  }
  return {
    kind,
    last,
    head: git(["rev-parse", "main"], dir),
    commits: bodies.length,
    notes,
    withoutNotes,
    suggest: {
      patch: bump(last ?? "v0.0.0", "patch"),
      minor: bump(last ?? "v0.0.0", "minor"),
      major: bump(last ?? "v0.0.0", "major"),
    },
    key: releaseKey(dir) ? true : false,
  };
}

/**
 * main'in ucuna imzalı etiket; depodaki allowed_signers ile hemen doğrulanır. Göndermez.
 * @param {{ root: string, version: string, yes?: boolean }} o
 */
export function cut(o) {
  if (!o.yes) throw new Error("cutting a release needs the maintainer's approval (--yes)");
  const root = resolve(o.root);
  const dir = checkout(root);
  const key = releaseKey(dir);
  if (!key) throw new Error(`no release key here, or its public key is not in ${SIGNERS_FILE}`);
  const tag = String(o.version ?? "").trim();
  if (!parseVersion(tag)) throw new Error(`not a version: ${tag} (vX.Y.Z or vX.Y.Z-beta.N)`);
  const tags = versionTags(dir);
  if (tags.includes(tag)) throw new Error(`${tag} already exists`);
  const last = tags.at(-1);
  if (last && compareVersions(tag, last) <= 0) throw new Error(`${tag} is not newer than ${last}`);
  const st = status(root);
  const message = [`Mensyn ${tag}`, "", ...st.notes.map((n) => `- ${n}`)].join("\n").trim();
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
      "main",
    ],
    dir,
  );
  const sig = verifyTagSignature(dir, tag, join(dir, SIGNERS_FILE));
  if (!sig.ok) {
    tryGit(["tag", "-d", tag], dir);
    throw new Error(`the new tag did not verify (${sig.reason}); it was removed`);
  }
  return { result: "tagged", tag, commit: st.head, principal: sig.principal, pushed: false };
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
  try {
    if (a._ === "status") console.log(JSON.stringify(status(root)));
    else if (a._ === "cut")
      console.log(
        JSON.stringify(cut({ root, version: String(a.version ?? ""), yes: a.yes === true })),
      );
    else if (a._ === "keygen")
      console.log(
        JSON.stringify(keygen({ backup: typeof a.backup === "string" ? a.backup : undefined })),
      );
    else {
      console.error("usage: release.mjs status|cut|keygen [--root <kök>]");
      process.exit(2);
    }
  } catch (e) {
    console.error(/** @type {Error} */ (e).message);
    process.exit(1);
  }
}
