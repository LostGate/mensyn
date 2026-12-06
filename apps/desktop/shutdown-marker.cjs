// Windows oturum sonu (kapatma/yeniden başlatma/oturum kapatma): koordinatörün açılışta "bilgisayar
// kapandı" ile "terminal sunucusu çöktü"yü ayırması için küçük işaret (coordinator/src/kapanis.ts).
// Olay yalnız pencere açıkken gelir; Windows sonlandırmadan önce az süre tanır: yazım eşzamanlı ve tek.
const { mkdirSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");

const WINDOWS_MARKER = "kapanis-windows.json";

/** Veri klasöründeki ekip klasörü: ekip · team (yeni ad; packages/shared/src/yerlesim.mjs). */
function teamFolder(data) {
  const { existsSync } = require("node:fs");
  const { basename } = require("node:path");
  if (existsSync(join(data, "team"))) return join(data, "team");
  if (existsSync(join(data, "ekip"))) return join(data, "ekip");
  return join(data, basename(data).toLowerCase() === "data" ? "team" : "ekip");
}

/** `<DB_PATH klasörü>/ekip/kapanis-windows.json`; hata yutulur (kapanışı geciktirmez). */
function writeShutdownMarker(dbPath, reason, now = Date.now()) {
  try {
    const dir = teamFolder(dirname(dbPath));
    mkdirSync(dir, { recursive: true });
    // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
    const path = join(dir, WINDOWS_MARKER);
    writeFileSync(path, JSON.stringify({ zaman: now, neden: reason, time: now, reason }));
    return path;
  } catch {
    return null;
  }
}

/** Pencereye ve güç izleyicisine bağlar (session-end: Windows; shutdown: macOS/Linux). */
let powerHooked = false;
function watchShutdown({ window, powerMonitor, dbPath }) {
  window.on("session-end", () => writeShutdownMarker(dbPath, "session-end"));
  // Pencere yeniden açılınca güç izleyicisine ikinci kez bağlanmaz.
  if (powerHooked || !powerMonitor?.on) return;
  powerHooked = true;
  powerMonitor.on("shutdown", () => writeShutdownMarker(dbPath, "shutdown"));
}

module.exports = { WINDOWS_MARKER, writeShutdownMarker, watchShutdown };
