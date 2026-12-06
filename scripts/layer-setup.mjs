// Çekirdek / kullanıcı katmanı kurulumu ve göçü (Mensyn güncelleme mimarisi, Aşama 1, 2026-12-06).
// Üç iş, üçü de tekrar çalıştırmaya dayanıklı ve var olanın üzerine yazmaz:
//   1. `.env` → `<veri>\config\.env` (eski `system\.env` önce `<veri>\backups\layer-setup-<damga>\` altına
//      kopyalanır, sonra taşınır). Kod iki yeri de okur (yerlesim.mjs envFileFor).
//   2. `<kök>\extensions\` iskeleti: plugins\, overrides\, README.md, mensyn.lock.json; git varsa ayrı depo.
//   3. `setup.json`'da `mode` yoksa yazılır: var olan kurulum "developer" (bugünkü davranış sürer).
//
// Yalnız SOĞUK BAŞLANGIÇTA (scripts/start.ps1) ve kurulumda çağrılır; canlı güncellemeden çağrılmaz:
// canlı güncelleme geri alınırsa eski kod `.env`'i eski yerde arar.
//
//   node scripts/layer-setup.mjs migrate --root <kök> [--dry-run]
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  LOCK_FILE,
  dataPlaceResolve,
  envFileCandidates,
  extensionsFolder,
  placeResolve,
} from "../packages/shared/src/yerlesim.mjs";

/** Kurulum modları: kullanıcı (çekirdek ana depodan gelir) · geliştirici (ekip çekirdeği geliştirir). */
export const MODES = ["user", "developer"];

const stamp = () =>
  new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");

/** UTF-8 (BOM'suz), atomik; dosya varsa dokunmaz. @returns {boolean} yazıldı mı */
function writeIfMissing(path, text) {
  if (existsSync(path)) return false;
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, text, "utf8");
  renameSync(temporary, path);
  return true;
}

/**
 * Eski `system\.env`'i yeni yere taşır. Yeni yerde dosya varsa hiçbir şey yapmaz (eski kopya kalır, rapor
 * edilir: hangisinin doğru olduğuna kullanıcı karar verir).
 * @param {string} system
 * @param {{ dryRun?: boolean, now?: string }} [o]
 * @returns {{ durum: "tasindi" | "yeni-var" | "eski-yok" | "plan", eski: string, yeni: string, yedek?: string }}
 */
export function moveEnvToConfig(system, o = {}) {
  const c = envFileCandidates(resolve(system));
  if (!existsSync(c.eski)) return { durum: "eski-yok", eski: c.eski, yeni: c.yeni };
  if (existsSync(c.yeni)) return { durum: "yeni-var", eski: c.eski, yeni: c.yeni };
  const backup = join(dataPlaceResolve(c.veri, "yedek"), `layer-setup-${o.now ?? stamp()}`, ".env");
  if (o.dryRun) return { durum: "plan", eski: c.eski, yeni: c.yeni, yedek: backup };
  mkdirSync(dirname(backup), { recursive: true });
  copyFileSync(c.eski, backup);
  mkdirSync(dirname(c.yeni), { recursive: true });
  try {
    renameSync(c.eski, c.yeni);
  } catch {
    // Kilitli ya da başka birimde: kopyala, sonra sil (kopya yedekte de var).
    copyFileSync(c.eski, c.yeni);
    unlinkSync(c.eski);
  }
  return { durum: "tasindi", eski: c.eski, yeni: c.yeni, yedek: backup };
}

const README = `# extensions

This folder is your own layer of Mensyn. Updates from the main repository never write here.

- \`plugins/<id>/\`: plugins (skills, rules, playbooks, settings). Each has a \`mensyn.plugin.json\`.
- \`overrides/\`: files that replace a core default with the same name (\`team/\`, \`playbooks/\`, \`skills/\`).
- \`${LOCK_FILE}\`: which plugins are enabled, in order. Later layers win: core, plugins, overrides, your data.

The folder is its own git repository, so your changes keep their history.
`;

const LOCK = { version: 1, plugins: [] };
const GITIGNORE = "*.tmp\n.env\n.env.*\nsecrets/\n";

/**
 * `<kök>\extensions` iskeleti. `git` verilirse (varsayılan: PATH'teki git) klasör ayrı depo yapılır ve
 * ilk commit atılır; git yoksa ya da hata verirse iskelet yine kurulur.
 * @param {string} root
 * @param {{ git?: boolean, dryRun?: boolean }} [o]
 * @returns {{ klasor: string, yazilan: string[], git: "yeni" | "var" | "yok" | "hata" | "plan" }}
 */
export function ensureExtensions(root, o = {}) {
  const dir = extensionsFolder(resolve(root));
  const written = [];
  if (o.dryRun) return { klasor: dir, yazilan: existsSync(dir) ? [] : [dir], git: "plan" };
  for (const sub of ["plugins", "overrides"]) {
    const p = join(dir, sub);
    if (!existsSync(p)) {
      mkdirSync(p, { recursive: true });
      written.push(p);
    }
    // Boş klasör git'te durmaz: yer tutucu.
    const keep = join(p, ".gitkeep");
    if (writeIfMissing(keep, "")) written.push(keep);
  }
  for (const [name, text] of [
    ["README.md", README],
    [LOCK_FILE, `${JSON.stringify(LOCK, null, 2)}\n`],
    [".gitignore", GITIGNORE],
  ]) {
    const p = join(dir, name);
    if (writeIfMissing(p, text)) written.push(p);
  }
  let git = "yok";
  if (o.git !== false) {
    if (existsSync(join(dir, ".git"))) git = "var";
    else
      try {
        const run = (...args) =>
          execFileSync("git", ["-C", dir, ...args], { stdio: "pipe", windowsHide: true });
        run("init", "-q", "-b", "main");
        run("add", "-A");
        run(
          "-c",
          "user.name=Mensyn",
          "-c",
          "user.email=mensyn@localhost",
          "commit",
          "-q",
          "-m",
          "Create extensions layer",
        );
        git = "yeni";
      } catch {
        git = "hata";
      }
  }
  return { klasor: dir, yazilan: written, git };
}

/**
 * `setup.json`'a `mode` yazar (yoksa). Dosya yoksa ya da okunamazsa dokunmaz.
 * @param {string} root
 * @param {"user" | "developer"} mode
 * @param {{ dryRun?: boolean }} [o]
 * @returns {{ dosya: string, durum: "yazildi" | "var" | "dosya-yok" | "bozuk" | "plan", mode?: string }}
 */
export function ensureSetupMode(root, mode, o = {}) {
  if (!MODES.includes(mode)) throw new Error(`Geçersiz mod: ${mode}`);
  const file = dataPlaceResolve(placeResolve(resolve(root), "veri"), "kurulum.json");
  if (!existsSync(file)) return { dosya: file, durum: "dosya-yok" };
  let setup;
  try {
    const text = readFileSync(file, "utf8");
    setup = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { dosya: file, durum: "bozuk" };
  }
  if (!setup || typeof setup !== "object" || Array.isArray(setup))
    return { dosya: file, durum: "bozuk" };
  if (MODES.includes(setup.mode)) return { dosya: file, durum: "var", mode: setup.mode };
  if (o.dryRun) return { dosya: file, durum: "plan", mode };
  setup.mode = mode;
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(setup, null, 2)}\n`, "utf8");
  renameSync(temporary, file);
  return { dosya: file, durum: "yazildi", mode };
}

/**
 * Var olan kurulumun göçü (soğuk başlangıç). Sistem klasörü kökün altındaki `system` (ya da `sistem`).
 * @param {string} root
 * @param {{ dryRun?: boolean, git?: boolean, system?: string }} [o]
 */
export function migrate(root, o = {}) {
  const r = resolve(root);
  const system = o.system ?? placeResolve(r, "sistem");
  return {
    env: moveEnvToConfig(system, o),
    extensions: ensureExtensions(r, o),
    mode: ensureSetupMode(r, "developer", o),
  };
}

function arg(argv, name) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")
    ? argv[i + 1]
    : undefined;
}

function main(argv) {
  if (argv[0] !== "migrate")
    throw new Error("Kullanım: layer-setup.mjs migrate --root <kök> [--dry-run]");
  const root = arg(argv, "root");
  if (!root) throw new Error("--root gerekli.");
  const result = migrate(root, { dryRun: argv.includes("--dry-run") });
  const e = result.env;
  console.log(
    `env: ${e.durum}${e.durum === "tasindi" || e.durum === "plan" ? ` ${e.eski} -> ${e.yeni} (yedek ${e.yedek})` : ""}`,
  );
  if (e.durum === "yeni-var")
    console.log(`env: UYARI iki dosya var; ${e.yeni} okunuyor, ${e.eski} elle silinebilir`);
  console.log(
    `extensions: ${result.extensions.klasor} git=${result.extensions.git} yeni=${result.extensions.yazilan.length}`,
  );
  console.log(`mode: ${result.mode.durum}${result.mode.mode ? ` (${result.mode.mode})` : ""}`);
}

if (isMainModule(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
