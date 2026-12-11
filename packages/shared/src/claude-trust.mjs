// Claude Code klasör güveni (~/.claude.json `projects.<yol>.hasTrustDialogAccepted`).
// Kurulum, kullanıcı bir kez onay verince Mensyn kökünü güvenilir yazar; ekip terminalleri (cwd = kök) ve
// kökün altındaki her klasör (.worktrees, projects) artık "Do you trust the files in this folder?" sormaz.
// Claude Code 2.1.337 ile doğrulandı (2026-12-09): üst klasörün güveni alt klasörleri kapsar; anahtar yazıma
// birebir duyarlıdır (ileri bölü, sonda bölü yok, harf büyüklüğü cwd ile aynı).
//
//   node claude-trust.mjs status --root <kök>
//   node claude-trust.mjs grant  --root <kök> [--record <.env>]   güven yazar; --record onayı .env'e kaydeder
import {
  copyFileSync,
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { isMainModule } from "./main-module.mjs";

/** Kullanıcının onayı: .env'de bu anahtar açıksa koordinatör güveni eksik bulunca yeniden yazar. */
export const TRUST_CONSENT_KEY = "WORKSPACE_CLAUDE_TRUST";

const ON = new Set(["1", "on", "true", "yes"]);

/** @param {Record<string, string | undefined>} [env] */
export function trustConsent(env = process.env) {
  return ON.has(
    String(env[TRUST_CONSENT_KEY] ?? "")
      .trim()
      .toLowerCase(),
  );
}

/** Claude Code'un genel ayar dosyası (CLAUDE_CONFIG_DIR verilmişse onun içinde). */
export function claudeConfigFile(env = process.env) {
  const dir = env.CLAUDE_CONFIG_DIR;
  return dir ? join(dir, ".claude.json") : join(homedir(), ".claude.json");
}

/** Claude Code'un proje anahtarı: `C:\Mensyn\` → `C:/Mensyn` (harf büyüklüğü korunur). @param {string} dir */
export function trustKey(dir) {
  const k = dir.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[a-zA-Z]:$/.test(k) ? `${k}/` : k;
}

/** @param {string} file */
function readConfig(file) {
  if (!existsSync(file)) return null;
  const text = readFileSync(file, "utf8");
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
}

/**
 * Klasör güvenilir mi: kendisi ya da üst klasörlerinden biri (Claude Code'un baktığı gibi, yazıma duyarlı).
 * @param {string} dir
 * @param {Record<string, { hasTrustDialogAccepted?: boolean }>} projects
 * @returns {string | null} güveni veren anahtar
 */
function trustedBy(dir, projects) {
  let key = trustKey(dir);
  for (;;) {
    if (projects[key]?.hasTrustDialogAccepted === true) return key;
    const i = key.lastIndexOf("/");
    if (i <= 0) return null;
    const up = trustKey(key.slice(0, i));
    if (up === key) return null;
    key = up;
  }
}

/**
 * Mensyn kökünün güven durumu (ilk açılış kontrol listesi bunu okur).
 * @param {string} root
 * @param {{ configFile?: string, env?: Record<string, string | undefined> }} [opts]
 */
export function trustStatus(root, opts = {}) {
  const env = opts.env ?? process.env;
  const configFile = opts.configFile ?? claudeConfigFile(env);
  let projects = {};
  let readable = true;
  try {
    projects = readConfig(configFile)?.projects ?? {};
  } catch {
    readable = false;
  }
  const by = readable ? trustedBy(root, projects) : null;
  return {
    root,
    key: trustKey(root),
    trusted: by !== null,
    trustedBy: by,
    consent: trustConsent(env),
    configFile,
    readable,
  };
}

/**
 * Kökü güvenilir yazar. Önce yedek (`.claude.json.mensyn-backup`, ilk sefer), diğer anahtarlara dokunmaz,
 * geçici dosya + rename ile atomik yazar. Zaten güvenilirse dosyaya dokunmaz.
 * @param {string} root
 * @param {{ configFile?: string, env?: Record<string, string | undefined> }} [opts]
 * @returns {{ changed: boolean, key: string, configFile: string, backup: string | null }}
 */
export function grantTrust(root, opts = {}) {
  const configFile = opts.configFile ?? claudeConfigFile(opts.env ?? process.env);
  const key = trustKey(root);
  const config = readConfig(configFile) ?? {};
  if (typeof config !== "object" || Array.isArray(config))
    throw new Error(`${configFile} beklenen biçimde değil`);
  const projects = (config.projects ??= {});
  if (trustedBy(root, projects)) return { changed: false, key, configFile, backup: null };
  let backup = null;
  if (existsSync(configFile)) {
    backup = `${configFile}.mensyn-backup`;
    if (!existsSync(backup)) copyFileSync(configFile, backup);
  }
  projects[key] = { ...(projects[key] ?? {}), hasTrustDialogAccepted: true };
  const tmp = join(dirname(configFile), `.claude.json.mensyn-${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(config, null, 2), "utf8");
  renameSync(tmp, configFile);
  return { changed: true, key, configFile, backup };
}

/** Onayı .env'e bir kez kaydeder (anahtar varsa dokunmaz). @param {string} envFile */
export function recordConsent(envFile) {
  const text = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  if (new RegExp(`^\\s*${TRUST_CONSENT_KEY}\\s*=`, "m").test(text)) return false;
  const sep = text && !text.endsWith("\n") ? "\n" : "";
  appendFileSync(
    envFile,
    `${sep}# Claude Code bu kök klasöre güvenir (kurulumda onaylandı); ekip terminalleri güven sorusu sormaz.\n${TRUST_CONSENT_KEY}=1\n`,
    "utf8",
  );
  return true;
}

if (isMainModule(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (/** @type {string} */ n) => {
    const i = args.indexOf(`--${n}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const root = opt("root");
  if (!root || !["status", "grant"].includes(args[0] ?? "")) {
    console.error("usage: claude-trust.mjs status|grant --root <kök> [--record <.env>]");
    process.exit(2);
  }
  if (args[0] === "status") console.log(JSON.stringify(trustStatus(root), null, 2));
  else {
    const r = grantTrust(root);
    const envFile = opt("record");
    if (envFile) recordConsent(envFile);
    console.log(
      r.changed
        ? `Claude Code güveni yazıldı: ${r.key}`
        : `Claude Code bu klasöre zaten güveniyor: ${r.key}`,
    );
  }
}
