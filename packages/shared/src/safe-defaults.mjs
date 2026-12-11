// Güvenli varsayılanlar: yeni kurulum kapalı başlar. Uzak erişim (Tailscale) ve geniş izin kipi (auto)
// yalnızca .env'de açıkça açılınca çalışır. bypassPermissions hiçbir değerle seçilemez.
// Bu ayarlar gelmeden önce kurulmuş bir Workspace'in davranışı değişmesin diye `pinSecurityDefaults`
// eksik anahtarları bir kez .env'e yazar: eski kurulumda bugünkü değerler, yenisinde güvenli değerler.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { parseEnv } from "node:util";

export const REMOTE_ACCESS_KEY = "WORKSPACE_REMOTE_ACCESS";
export const PERMISSION_MODE_KEY = "WORKSPACE_PERMISSION_MODE";
export const PERMISSION_MODES = ["default", "acceptEdits", "auto"];

/** Yeni kurulumun değerleri. */
export const SAFE_DEFAULTS = { [REMOTE_ACCESS_KEY]: "off", [PERMISSION_MODE_KEY]: "default" };
/** Bu ayarlar gelmeden önceki davranış (var olan kurulum bunlarla sabitlenir). */
export const LEGACY_DEFAULTS = { [REMOTE_ACCESS_KEY]: "on", [PERMISSION_MODE_KEY]: "auto" };

const ON = new Set(["1", "on", "true", "yes", "acik", "açık"]);

/** Tailnet'ten gelen istek kabul edilsin mi: yalnızca açıkça açıksa. */
export function remoteAccessEnabled(env = process.env) {
  return ON.has(
    String(env[REMOTE_ACCESS_KEY] ?? "")
      .trim()
      .toLowerCase(),
  );
}

/** Günlük güncelleme denetimi (ana depodan etiket indirme). Yalnız açıkça "off" ise kapalı. */
export const UPDATE_CHECK_KEY = "WORKSPACE_UPDATE_CHECK";
const OFF = new Set(["0", "off", "false", "no", "kapali", "kapalı"]);

export function updateCheckEnabled(env = process.env) {
  return !OFF.has(
    String(env[UPDATE_CHECK_KEY] ?? "")
      .trim()
      .toLowerCase(),
  );
}

/** Ekip oturumlarının izin kipi; tanınmayan ya da boş değer güvenli kipe düşer. */
export function teamPermissionMode(env = process.env) {
  const v = String(env[PERMISSION_MODE_KEY] ?? "").trim();
  return PERMISSION_MODES.includes(v) ? v : "default";
}

const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/**
 * .env'de eksik güvenlik anahtarlarını bir kez yazar ve yazılanları döndürür. .env yoksa dokunmaz.
 * Eski kurulum işareti: .env'deki DB_PATH'te veritabanı zaten var (yeni kurulumda ilk açılışta yoktur;
 * kurulum betiği .env'i .env.example'dan yazdığı için anahtarlar zaten gelir).
 */
export function pinSecurityDefaults(envPath, opts = {}) {
  if (!existsSync(envPath)) return {};
  const text = stripBom(readFileSync(envPath, "utf8"));
  const current = parseEnv(text);
  const missing = [REMOTE_ACCESS_KEY, PERMISSION_MODE_KEY].filter((k) => current[k] === undefined);
  if (!missing.length) return {};
  const dbPath = current.DB_PATH?.trim();
  const legacy =
    opts.legacy ??
    (!!dbPath && existsSync(isAbsolute(dbPath) ? dbPath : resolve(envPath, "..", dbPath)));
  const source = legacy ? LEGACY_DEFAULTS : SAFE_DEFAULTS;
  const written = Object.fromEntries(missing.map((k) => [k, source[k]]));
  const lines = [
    "",
    legacy
      ? "# Güvenlik anahtarları: bu kurulum önceki davranışla sabitlendi (uzak erişim açık, izin kipi auto)."
      : "# Güvenlik anahtarları: yeni kurulum kapalı başlar.",
    ...missing.map((k) => `${k}=${written[k]}`),
    "",
  ];
  appendFileSync(
    envPath,
    (text.endsWith("\n") || !text ? "" : "\n") + lines.join("\n").replace(/^\n/, ""),
  );
  return written;
}
