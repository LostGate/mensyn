// Çevrimdışı güncelleme paketi: Mensyn-Setup.exe ile kurulmuş (kullanıcı kurulumu) bir makineyi, ana depo
// yayımlanmadan yeni imzalı sürüme geçirir. Hiçbir şeyi uzağa göndermez (push/yayın yok).
//
//   node scripts/installer/update-kit.mjs --tag vX.Y.Z [--repo <git deposu>] [--out <klasör>]
//
// --repo  etiketin bulunduğu depo (varsayılan: bu checkout). Dışarı verilecek paket açık kaynak dışa aktarım
//         deposundan üretilmeli (bundle deponun etikete kadar olan geçmişini taşır).
// --tag   sürüm etiketi (varsayılan: depodaki en yeni). Etiket kendi allowed_signers'ındaki anahtarla imzalı
//         olmalı; kurulumun güvenilen imzacıları da onu doğrular (core\trusted_signers).
// --out   çıktı klasörü (varsayılan <kök>\data\temp\mensyn-guncelleme\paket).
//
// Çıktı: mensyn.bundle (HEAD, main, etiket; ön koşulsuz), Guncelle.ps1 (apply-update.ps1), Guncelle.cmd,
// SHA256SUMS.txt. Laptopta Guncelle.cmd → etiket core\repo.git'e alınır (origin değişmez) → core-update.mjs
// update (hazırla → anlık kopya → çevir → sağlık; geçmezse önceki sürüme döner). Veri klasörüne dokunulmaz.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModule } from "../../packages/shared/src/main-module.mjs";
import { placeResolve } from "../../packages/shared/src/yerlesim.mjs";
import { checkTag, latestTag, parseArgs } from "./build.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");

/** @param {string} cwd @param {string[]} args */
const git = (cwd, args) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** Guncelle.cmd: Guncelle.ps1'i Windows'un kendi PowerShell'iyle çalıştırır (yalnız ASCII: cmd). */
export const UPDATE_CMD = [
  "@echo off",
  "rem Mensyn - cevrimdisi guncelleme (GitHub gerekmez). Veriler ve ayarlar korunur.",
  `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Guncelle.ps1" %*`,
  "pause",
  "",
].join("\r\n");

/**
 * Paketi yazar. Etiket imzasızsa ya da kendi allowed_signers'ıyla doğrulanmıyorsa hata verir.
 * @param {{ repo: string, tag: string, out: string }} o
 * @returns {{ bundle: string, files: string[], sums: Record<string, string> }}
 */
export function writeUpdateKit(o) {
  const repo = resolve(o.repo);
  const out = resolve(o.out);
  const work = mkdtempSync(join(tmpdir(), "mensyn-update-kit-"));
  try {
    checkTag(repo, o.tag, work);
    mkdirSync(out, { recursive: true });
    // Yalnız etiket ve onu gösteren main (HEAD): kaynak deponun başka dal/etiketi taşınmaz; tam geçmiş
    // (ön koşulsuz) olduğundan her kurulumun yalın klonuna alınabilir.
    const bare = join(work, "bundle.git");
    git(work, ["init", "-q", "--bare", bare]);
    git(bare, ["fetch", "-q", "--no-tags", repo, `+refs/tags/${o.tag}:refs/tags/${o.tag}`]);
    git(bare, ["update-ref", "refs/heads/main", `${o.tag}^{commit}`]);
    git(bare, ["symbolic-ref", "HEAD", "refs/heads/main"]);
    const bundle = join(out, "mensyn.bundle");
    git(bare, ["bundle", "create", bundle, "HEAD", "main", `refs/tags/${o.tag}`]);
    git(bare, ["bundle", "verify", bundle]);
    copyFileSync(join(HERE, "apply-update.ps1"), join(out, "Guncelle.ps1"));
    writeFileSync(join(out, "Guncelle.cmd"), UPDATE_CMD);
    const files = [bundle, join(out, "Guncelle.ps1"), join(out, "Guncelle.cmd")];
    /** @type {Record<string, string>} */
    const sums = {};
    for (const f of files)
      sums[basename(f)] = createHash("sha256").update(readFileSync(f)).digest("hex");
    writeFileSync(
      join(out, "SHA256SUMS.txt"),
      `${Object.entries(sums)
        .map(([n, h]) => `${h}  ${n}`)
        .join("\n")}\n`,
    );
    return { bundle, files, sums };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (isMainModule(import.meta.url)) {
  try {
    const a = parseArgs(process.argv.slice(2));
    const repo = resolve(a.repo ?? REPO);
    const tag = a.tag ?? latestTag(git(repo, ["tag", "--list", "v*"]).split(/\r?\n/));
    if (!tag) throw new Error(`no version tag in ${repo}`);
    const root = resolve(
      git(REPO, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
      "..",
      "..",
    );
    const out = a.out ?? join(placeResolve(root, "veri", "gecici"), "mensyn-guncelleme", "paket");
    const r = writeUpdateKit({ repo, tag, out });
    console.log(`Güncelleme paketi (${tag}): ${dirname(r.bundle)}`);
    for (const [n, h] of Object.entries(r.sums)) console.log(`  ${n}  ${h}`);
  } catch (e) {
    console.error(/** @type {Error} */ (e).message);
    process.exit(1);
  }
}
