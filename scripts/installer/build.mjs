// Mensyn-Setup.exe üretimi (Windows yükleyicisi, Inno Setup: npm "innosetup" geliştirme bağımlılığı).
// Hiçbir şeyi uzağa göndermez (push/yayın yok). İmza komutu verilmezse exe imzasızdır (SmartScreen ve
// Akıllı Uygulama Denetimi notu: KURULUM.txt).
//
//   npm run installer -- [--tag vX.Y.Z] [--repo <git deposu>] [--upstream <url>] [--out <Mensyn-Setup.exe>]
//                        [--sign "<imza komutu; $f = imzalanacak dosya>"] [--kit <klasör>]
//
// --repo     etiketin bulunduğu depo (varsayılan: bu checkout). Exe bu deponun etikete kadar olan
//            geçmişini (git bundle) taşır: dışarı verilecek exe açık kaynak dışa aktarım deposundan üretilmeli.
// --tag      sürüm etiketi (varsayılan: depodaki en yeni sürüm etiketi). Etiket, kendi ağacındaki
//            allowed_signers'taki anahtarla imzalı olmalı (kullanıcı kurulumu imzasız etiketi kurmaz).
// --upstream kullanıcı kurulumunun güncellemeleri alacağı ana depo adresi (varsayılan UPSTREAM:
//            https://github.com/LostGate/mensyn.git; sürümler GitHub Releases'te).
// --out      çıktı exe (varsayılan <kök>\data\temp\mensyn-yukleyici\Mensyn-Setup.exe).
// --sign     kod imzası komutu (yoksa MENSYN_SIGN_COMMAND ortam değişkeni; o da yoksa imzasız). Inno onu
//            imzalanacak dosya için çalıştırır; $f tırnaklı dosya yoludur. Sertifika gelince yalnız bu ayar, ör.:
//              signtool sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /a $f
//            Üretimden sonra imza Get-AuthenticodeSignature ile denetlenir (geçerli değilse hata).
// --kit      exe'nin yanına aynı etiketten çevrimdışı yedek paket: mensyn.bundle, scripts\setup.ps1,
//            get-mensyn.ps1, Kur.cmd. Exe'yi Akıllı Uygulama Denetimi engellerse Kur.cmd aynı kullanıcı
//            kurulumunu Microsoft imzalı powershell.exe ile yapar (adres yayımlanmadan da).
//
// Hazırlık klasörü (geçici): tree\ (etiketten scripts + packages\shared + claude\exe.ts: setup.ps1'in
// kurulumdan önce çalışan kısmı), mensyn.bundle, mensyn.ico, art\ (sihirbaz görselleri).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareVersions,
  parseVersion,
  SIGNERS_FILE,
  verifyTagSignature,
} from "../../packages/shared/src/core-version.mjs";
import { isMainModule } from "../../packages/shared/src/main-module.mjs";
import { placeResolve } from "../../packages/shared/src/yerlesim.mjs";
import { makeArt } from "./art.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
/** Ana Mensyn deposu: kullanıcı kurulumu güncellemeleri buradan alır (`origin`). */
export const UPSTREAM = "https://github.com/LostGate/mensyn.git";
const TAR =
  process.platform === "win32"
    ? join(process.env.SystemRoot || "C:/Windows", "System32", "tar.exe")
    : "tar";

/** Kurulumdan önce (önkoşullar, adopt) gereken dosyalar; geri kalanı sürüm klasöründen çalışır. */
export const TREE_PATHS = [
  "scripts",
  "packages/shared",
  "apps/coordinator/src/claude/exe.ts",
  "apps/desktop/workspace.ico",
  "apps/desktop/ikon/mensyn-ikon.svg",
];

/** @param {string[]} argv */
export function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
    out[a.slice(2)] = v;
    i++;
  }
  return out;
}

/** En yeni sürüm etiketi (beta dahil). @param {string[]} tags */
export function latestTag(tags) {
  return (
    tags
      .filter((t) => parseVersion(t))
      .sort(compareVersions)
      .at(-1) ?? null
  );
}

/** Inno'nun dört parçalı sayısal sürümü: v1.2.3-beta.4 → 1.2.3.4, v1.2.3 → 1.2.3.0. @param {string} tag */
export function innoVersion(tag) {
  const v = parseVersion(tag);
  if (!v) throw new Error(`not a version tag: ${tag}`);
  return `${v.major}.${v.minor}.${v.patch}.${v.beta ?? 0}`;
}

/**
 * ISCC tanımları (mensyn.iss bunları bekler). İmza komutu varsa /DSign ve "MensynSign" imza aracı.
 * @param {{ tag: string, staging: string, out: string, upstream?: string, sign?: string }} o
 */
export function issDefines(o) {
  const out = resolve(o.out);
  const base = basename(out).replace(/\.exe$/i, "");
  if (/["\r\n]/.test(o.upstream ?? "")) throw new Error("invalid --upstream");
  const sign = o.sign?.trim();
  if (sign && (!sign.includes("$f") || /[\r\n]/.test(sign)))
    throw new Error("sign command must be one line and contain $f (the file to sign)");
  return [
    ...(sign ? ["/DSign=1", `/SMensynSign=${sign}`] : []),
    `/DTag=${o.tag}`,
    `/DAppVersion=${o.tag.replace(/^v/, "")}`,
    `/DVersionInfo=${innoVersion(o.tag)}`,
    `/DStaging=${resolve(o.staging)}`,
    `/DOutputDir=${dirname(out)}`,
    `/DOutputBase=${base}`,
    `/DUpstream=${o.upstream ?? ""}`,
  ];
}

/** @param {string} cwd @param {string[]} args @param {object} [o] */
const git = (cwd, args, o = {}) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    ...o,
  }).trim();

/** ISCC.exe (npm innosetup). */
export function isccPath() {
  const pkg = createRequire(join(REPO, "package.json")).resolve("innosetup/package.json");
  return join(dirname(pkg), "bin", "ISCC.exe");
}

/**
 * Etiketi denetler (imza: etiketin kendi allowed_signers'ıyla — kullanıcı kurulumunun ilk kurulumda yaptığı gibi).
 * @param {string} repo @param {string} tag @param {string} dir geçici klasör
 */
export function checkTag(repo, tag, dir) {
  if (!parseVersion(tag)) throw new Error(`not a version tag: ${tag}`);
  let signers;
  try {
    signers = git(repo, ["show", `${tag}:${SIGNERS_FILE}`]);
  } catch {
    throw new Error(`${tag} has no ${SIGNERS_FILE}`);
  }
  const file = join(dir, "signers");
  writeFileSync(file, `${signers}\n`);
  const sig = verifyTagSignature(repo, tag, file);
  if (!sig.ok)
    throw new Error(
      `${tag} is not signed by a key in its ${SIGNERS_FILE} (${sig.reason}); cut a release with release.mjs first`,
    );
  return sig;
}

/**
 * Hazırlık klasörünü kurar.
 * @param {{ repo: string, tag: string, staging: string }} o
 */
export async function stage(o) {
  const { repo, tag, staging } = o;
  const tree = join(staging, "tree");
  mkdirSync(tree, { recursive: true });
  const tar = join(staging, "tree.tar");
  git(repo, ["archive", "--format=tar", "-o", tar, tag, "--", ...TREE_PATHS]);
  execFileSync(TAR, ["-xf", tar, "-C", tree], { windowsHide: true });
  rmSync(tar);
  for (const f of ["scripts/setup.ps1", "scripts/core-update.mjs", "scripts/uninstall.ps1"]) {
    if (!existsSync(join(tree, f)))
      throw new Error(`${tag} has no ${f} (installer needs a newer tag)`);
  }
  // Yalnız etiket ve onu gösteren main (HEAD): kurulumdaki yalın klon etiketi ve geçmişini alır, kaynak
  // deponun başka dal/etiketi taşınmaz. HEAD'siz bundle'dan klonda "git fetch origin" düşer.
  const bare = join(staging, "bundle.git");
  git(staging, ["init", "-q", "--bare", bare]);
  git(bare, ["fetch", "-q", "--no-tags", resolve(repo), `+refs/tags/${tag}:refs/tags/${tag}`]);
  git(bare, ["update-ref", "refs/heads/main", `${tag}^{commit}`]);
  git(bare, ["symbolic-ref", "HEAD", "refs/heads/main"]);
  git(bare, [
    "bundle",
    "create",
    join(staging, "mensyn.bundle"),
    "HEAD",
    "main",
    `refs/tags/${tag}`,
  ]);
  git(bare, ["bundle", "verify", join(staging, "mensyn.bundle")]);
  rmSync(bare, { recursive: true, force: true });
  writeFileSync(
    join(staging, "mensyn.ico"),
    readFileSync(join(tree, "apps", "desktop", "workspace.ico")),
  );
  await makeArt(join(tree, "apps", "desktop", "ikon", "mensyn-ikon.svg"), join(staging, "art"), {
    repo: REPO,
  });
  return { tree };
}

/** Kur.cmd: get-mensyn.ps1'i paketin bundle'ıyla kullanıcı kurulumu kipinde çalıştırır (yalnız ASCII: cmd). */
export const KIT_CMD = [
  "@echo off",
  "rem Mensyn - yedek kurulum (Mensyn-Setup.exe acilmazsa). Windows'un kendi PowerShell'iyle calisir.",
  `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$env:MENSYN_KIND='user'; $env:MENSYN_REPO='%~dp0mensyn.bundle'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Content -Raw -Encoding UTF8 -LiteralPath '%~dp0get-mensyn.ps1' | Invoke-Expression"`,
  "pause",
  "",
].join("\r\n");

/**
 * Çevrimdışı yedek paket (exe ile aynı etiket ve bundle).
 * @param {string} staging @param {string} kit
 */
export function writeKit(staging, kit) {
  mkdirSync(join(kit, "scripts"), { recursive: true });
  copyFileSync(join(staging, "mensyn.bundle"), join(kit, "mensyn.bundle"));
  copyFileSync(join(staging, "tree", "scripts", "setup.ps1"), join(kit, "scripts", "setup.ps1"));
  copyFileSync(join(staging, "tree", "scripts", "get-mensyn.ps1"), join(kit, "get-mensyn.ps1"));
  writeFileSync(join(kit, "Kur.cmd"), KIT_CMD);
}

/**
 * Authenticode imza durumu ("Valid", "NotSigned", ...; Windows PowerShell).
 * @param {string} file
 */
export function signatureStatus(file) {
  return execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "(Get-AuthenticodeSignature -LiteralPath $env:MENSYN_SIGNED_FILE).Status.ToString()",
    ],
    { encoding: "utf8", windowsHide: true, env: { ...process.env, MENSYN_SIGNED_FILE: file } },
  ).trim();
}

/** @param {string} file */
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** @param {Record<string, string>} a */
export async function build(a) {
  const repo = resolve(a.repo ?? REPO);
  const tag = a.tag ?? latestTag(git(repo, ["tag", "--list", "v*"]).split(/\r?\n/));
  if (!tag) throw new Error(`no version tag in ${repo}`);
  const root = resolve(
    git(REPO, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
    "..",
    "..",
  );
  const out = resolve(
    a.out ?? join(placeResolve(root, "veri", "gecici"), "mensyn-yukleyici", "Mensyn-Setup.exe"),
  );
  const sign = a.sign ?? process.env.MENSYN_SIGN_COMMAND ?? "";
  const staging = mkdtempSync(join(tmpdir(), "mensyn-setup-"));
  try {
    const sig = checkTag(repo, tag, staging);
    console.log(`Etiket: ${tag} (imza: ${sig.principal})`);
    await stage({ repo, tag, staging });
    if (a.kit) {
      writeKit(staging, resolve(a.kit));
      console.log(`Yedek paket: ${resolve(a.kit)}`);
    }
    mkdirSync(dirname(out), { recursive: true });
    const iscc = isccPath();
    execFileSync(
      iscc,
      [
        "/Q",
        ...issDefines({ tag, staging, out, upstream: a.upstream ?? UPSTREAM, sign }),
        join(HERE, "mensyn.iss"),
      ],
      {
        stdio: "inherit",
        windowsHide: true,
      },
    );
    if (sign) {
      const status = signatureStatus(out);
      if (status !== "Valid") throw new Error(`signature check failed: ${status}`);
      console.log("İmza: geçerli");
    } else console.log("İmza: yok (imzasız exe; --sign ya da MENSYN_SIGN_COMMAND)");
    const size = (statSync(out).size / 1024 / 1024).toFixed(1);
    const hash = sha256(out);
    writeFileSync(`${out}.sha256`, `${hash}  ${basename(out)}\n`);
    console.log(`Yükleyici: ${out} (${size} MB)\nSHA-256: ${hash}`);
    return { out, tag, sha256: hash };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (isMainModule(import.meta.url)) {
  build(parseArgs(process.argv.slice(2))).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
