// Masaüstü bildirimi (Windows bildirim köşesi): iş bitince sade "Mensyn — <iş adı>". Ses ve
// süsleme yok; tıklanınca pencere öne gelir ve ilgili sohbet açılır (sayfaya "bildirim-ac").
//
// Başlıktaki uygulama adı (2026-12-03): Electron 44 bildirim gösterirken zaman zaman Başlat menüsüne
// AUMID'imizle "Electron.lnk" yazar; Windows başlığı ondan alırsa "Electron" ve Electron simgesi
// görünür. `kisayolTemizle` her gösterimden önce çağrılır; ayrıca main.cjs klasörü izleyip yazıldığı
// an kaldırır (shortcut.cjs basiBosIzle).
const TITLE_MAX = 120;

/** Gelen veriyi doğrular: { baslik, proje } ya da null. */
function notificationData(d) {
  if (!d || typeof d.baslik !== "string" || !d.baslik.trim()) return null;
  const project =
    typeof d.proje === "string" && /^[a-z0-9][a-z0-9-]{0,60}$/.test(d.proje) ? d.proje : null;
  return { baslik: d.baslik.trim().slice(0, TITLE_MAX), proje: project };
}

/**
 * Bildirimi gösterir. `pencere()` güncel ana pencereyi verir (kapanmış olabilir). Gösterilen
 * bildirimler tıklanana/kapanana dek tutulur (çöpe giderse tıklama olayı kaybolur).
 */
function setupNotifications({ Notification, window, icon, clearShortcut }) {
  const open = new Set();
  const clear = () => {
    try {
      clearShortcut?.();
    } catch {
      // kısayol temizliği bildirimi engellemez
    }
  };
  return (raw) => {
    const d = notificationData(raw);
    if (!d || !Notification.isSupported()) return null;
    clear();
    const n = new Notification({ title: "Mensyn", body: d.baslik, silent: true, icon });
    open.add(n);
    const release = () => open.delete(n);
    n.on("click", () => {
      release();
      const win = window();
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      win.webContents.send("bildirim-ac", d.proje);
    });
    n.on("close", release);
    n.on("failed", release);
    n.show();
    return n;
  };
}

module.exports = { notificationData, setupNotifications };
