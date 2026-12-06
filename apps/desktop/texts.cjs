// Masaüstü kabuğunun metinleri: durum sayfası, sağ tık menüsü, uzak kip hataları, mini pencere.
// Dil, sayfanın bildirdiği arayüz dilidir (preload `dilAyarla` → main "dil"; web lib/dil.ts ile aynı
// globalThis.__wsDil). Son seçim userData\dil.json'da: sayfa açılmadan önceki ekranlar da onu
// kullanır. Varsayılan İngilizce.

const TEXTS = {
  en: {
    connecting: "Connecting…",
    retry: "Retry",
    connectingToLaptop: "Connecting to the laptop…",
    starting: "Starting Mensyn…",
    startFailed: "Mensyn couldn't start.",
    startFailedDetail: (logDir) => `Logs: ${logDir}\nPress F5 to retry.`,
    copy: "Copy",
    paste: "Paste",
    openInBrowser: "Open in browser",
    serverInvalid: (raw) => `WORKSPACE_SERVER is invalid: "${raw}"`,
    invalidAddress: "Invalid server address.",
    invalidAddressDetail: (error) => `${error}\nFix the address in the .env file.`,
    laptopNotReady: "Mensyn on the laptop isn't ready yet.",
    laptopNotReadyDetail: (host) =>
      `${host} responds, but the Coordinator isn't running.\nIt connects automatically once Mensyn starts on the laptop.`,
    laptopUnreachable: "Can't reach the laptop.",
    laptopUnreachableDetail: (host) =>
      `${host}\nIs the laptop on and awake, and is Tailscale connected on both computers?\nRetrying automatically every few seconds.`,
  },
  tr: {
    connecting: "Bağlanılıyor…",
    retry: "Yeniden dene",
    connectingToLaptop: "Laptopa bağlanılıyor…",
    starting: "Mensyn başlatılıyor…",
    startFailed: "Mensyn başlatılamadı.",
    startFailedDetail: (logDir) => `Günlükler: ${logDir}\nTekrar denemek için F5.`,
    copy: "Kopyala",
    paste: "Yapıştır",
    openInBrowser: "Tarayıcıda aç",
    serverInvalid: (raw) => `WORKSPACE_SERVER geçersiz: "${raw}"`,
    invalidAddress: "Sunucu adresi geçersiz.",
    invalidAddressDetail: (error) => `${error}\n.env dosyasındaki adresi düzeltin.`,
    laptopNotReady: "Laptoptaki Mensyn henüz hazır değil.",
    laptopNotReadyDetail: (host) =>
      `${host} yanıt veriyor ama koordinatör çalışmıyor.\nLaptopta Mensyn açılınca kendiliğinden bağlanır.`,
    laptopUnreachable: "Laptopa ulaşılamıyor.",
    laptopUnreachableDetail: (host) =>
      `${host}\nLaptop açık ve uyanık mı, iki bilgisayarda Tailscale bağlı mı?\nBirkaç saniyede bir kendiliğinden yeniden denenir.`,
  },
};

/** O anki dil: "en" | "tr". */
function activeLanguage() {
  return globalThis.__wsDil === "tr" ? "tr" : "en";
}

/** Dili seçer; geçersiz değer yok sayılır. Seçili dili döndürür. */
function selectLanguage(language) {
  if (language === "tr" || language === "en") globalThis.__wsDil = language;
  return activeLanguage();
}

/** O anki dilin metinleri. */
function m() {
  return TEXTS[activeLanguage()];
}

module.exports = { TEXTS, activeLanguage, selectLanguage, m };
