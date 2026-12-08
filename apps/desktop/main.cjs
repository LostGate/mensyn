// Workspace masaüstü uygulaması (Direktör kararı, 2026-09-27): tarayıcı sekmesi değil, kendi penceresi.
// Ekip terminalleri ve zamanlı işler arka plandaki Workspace servisinde çalışır (pencere kapansa da
// sürer); bu uygulama servisi gerekirse başlatır ve arayüzü kendi penceresinde gösterir.
// Uzak kip (remote.cjs): WORKSPACE_SERVER varsa başka bilgisayardaki Workspace'i açar, servis başlatmaz.
const {
  app,
  BrowserWindow,
  Menu,
  Notification,
  globalShortcut,
  ipcMain,
  nativeTheme,
  powerMonitor,
  shell,
} = require("electron");
const { spawn } = require("node:child_process");
const {
  existsSync,
  copyFileSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  watch,
  writeFileSync,
} = require("node:fs");
const {
  IDENTITY,
  NOTIFICATION_CLSID,
  watchStray,
  clearStrayShortcut,
  writeShortcutIdentity,
  shortcutPaths,
  renamePaths,
  migrateShortcutNames,
} = require("./shortcut.cjs");
const { basename, dirname, join, resolve } = require("node:path");
const { setupMini } = require("./mini.cjs");
const { setupNotifications } = require("./notification.cjs");
const { setupTaskbar } = require("./taskbar.cjs");
const { voiceShortcutControl } = require("./voice-shortcut.cjs");
const { watchShutdown } = require("./shutdown-marker.cjs");
const { insecureRemote, detectMode, checkHealth, isPage, remoteErrorText } = require("./remote.cjs");
const { titleOverlay, windowFrame, TITLE_HEIGHT, THEME_SOURCE } = require("./title-bar.cjs");
const { watchVisibility } = require("./window-visible.cjs");
const { activeLanguage, selectLanguage, m } = require("./texts.cjs");

// Sürüm klasöründen açıldıysa (Node bağlantıyı gerçek yola çözer: <kök>\core\v0.5.0) mantıksal yol
// <kök>\system kullanılır (yerlesim.mjs logicalSystemDir ile aynı kural).
const ROOT = (() => {
  const real = resolve(__dirname, "..", "..");
  const parent = dirname(real);
  const link = join(dirname(parent), "system");
  return basename(parent).toLowerCase() === "core" && existsSync(link) ? link : real;
})();
const STARTUP_TIMEOUT_MS = 180_000;
const BOM = new RegExp("^" + String.fromCharCode(0xfeff));

// Ayar dosyası: <kök>\data\config\.env (yeni yer, eski düzende veri\config), yoksa system\.env.
// Kural packages/shared/src/yerlesim.mjs envFileFor ile aynı (cjs, ESM içe aktarmadan).
function envFile() {
  const kok = resolve(ROOT, "..");
  for (const d of ["data", "veri"]) {
    const p = join(kok, d, "config", ".env");
    if (existsSync(p)) return p;
  }
  return join(ROOT, ".env");
}

function readEnvValue(key, fallback) {
  const file = envFile();
  if (!existsSync(file)) return fallback;
  for (const line of readFileSync(file, "utf8").replace(BOM, "").split(/\r?\n/)) {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*([^#]*)`).exec(line);
    if (m && m[1].trim()) return m[1].trim();
  }
  return fallback;
}

// Ortam değişkeni .env'den önce gelir (deneme: .env'e dokunmadan uzak kip).
const MODE = detectMode({
  value:
    process.env.WORKSPACE_SERVER ??
    process.env.WORKSPACE_SUNUCU ??
    readEnvValue("WORKSPACE_SERVER", readEnvValue("WORKSPACE_SUNUCU", "")),
  port: Number(readEnvValue("WEB_PORT", "4100")),
});
const BASE = MODE.base;
/** Workspace'in kendi sayfası mı (yerelde 127.0.0.1, uzak kipte sunucu kökeni). */
const isLocal = isPage(BASE);
console.log(`[workspace] ${MODE.remote ? "uzak" : "yerel"} kip: ${BASE || MODE.error}`);
// http ile verilen uzak adreste mikrofon ve bildirim çalışsın diye kökeni güvenli say (https'te gerekmez).
if (insecureRemote(MODE))
  app.commandLine.appendSwitch("unsafely-treat-insecure-origin-as-secure", BASE);
// Arayüz Türkçe: tarih/saat alanları ve diğer yerel denetimler sistem dili ne olursa olsun tr-TR.
app.commandLine.appendSwitch("lang", "tr-TR");

// Tema renkleri globals.css ile aynı; ek temada (OLED, Gece Mavisi…) onun zemini (title-bar.cjs).
let activeTheme = "koyu";
const background = () => titleOverlay(nativeTheme.shouldUseDarkColors, activeTheme).color;
const foreground = () => (nativeTheme.shouldUseDarkColors ? "#c1c0b5" : "#3d3d3a");

/**
 * Mensyn işareti (ikon/marka/isaret.svg ile aynı geometri, 1000'lik ızgara): m'yi çizen iki ajan omuz omuza,
 * öteki ajanlar çevresinde. m SF Rounded tipi yuvarlak harf (2026-12-08). Ajanlar sakin süzülür (x/y ayrı
 * sürelerle, hafif büyüyüp küçülerek); tepedeki koordinatör ayrıca nabız gibi atar. Azaltılmış harekette durur.
 */
function markSvg() {
  const c = "#EF6535";
  // [cx, cy, r, x genliği, y genliği, x/y/ölçek süresi (sn)]
  const agents = [
    [320, 152, 78, 30, 16, 4.6, 3.7, 5.4],
    [680, 152, 78, 28, 16, 5.0, 4.3, 5.8],
    [-54.3, 220, 60, 52, 54, 5.8, 4.7, 6.6],
    [1054.3, 220, 60, 48, 56, 6.2, 4.4, 6.2],
    [-130.3, 651.1, 60, 54, 50, 6.6, 5.1, 7.0],
    [1130.3, 651.1, 60, 50, 54, 6.0, 5.5, 6.8],
    [500, -100, 78, 40, 40, 5.2, 4.1, 6.0],
  ]
    .map(([x, y, r, ax, ay, tx, ty, ts], n) => {
      const dot =
        n === 6
          ? `<circle class="m" cx="${x}" cy="${y}" r="${r}"/>`
          : `<circle cx="${x}" cy="${y}" r="${r}"/>`;
      return (
        `<g class="sx" style="--ax:${ax}px;--tx:${tx}s;--dx:${-n * 1.3}s">` +
        `<g class="sy" style="--ay:${ay}px;--ty:${ty}s;--dy:${-(n * 0.9 + 0.5)}s;--ts:${ts}s;--ds:${-n * 1.7}s">${dot}</g></g>`
      );
    })
    .join("");
  const m = [
    "M140 880V358",
    "M140 550C152 430 214.88 350 327.2 350C434.34 350 500 415.66 500 522.8V880",
    "M500 550C512 430 574.88 350 687.2 350C794.34 350 860 415.66 860 522.8V880",
  ]
    .map((d) => `<path d="${d}"/>`)
    .join("");
  return (
    `<svg class="i" viewBox="-190 -304 1380 1380" overflow="visible" fill="${c}" aria-hidden="true">` +
    `<g fill="none" stroke="${c}" stroke-width="128" stroke-linecap="round">${m}</g>${agents}</svg>`
  );
}

const escape = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

/** Durum sayfası. `dugme`: uzak kipte "Yeniden dene" (sunucu adresine gider; olmazsa bu sayfa döner). */
function statusPage(text, detail = "", { button = false } = {}) {
  const retryButton = button
    ? `<button onclick="this.disabled=true;this.textContent='${m().connecting}';window.workspaceMasaustu?.yenidenDene?.()">${escape(m().retry)}</button>`
    : "";
  const html = `<!doctype html><html lang="${activeLanguage()}"><meta charset="utf-8"><title>Mensyn</title>
<style>
  html,body{height:100%;margin:0;background:${background()};color:${foreground()};
    font:15px "Segoe UI",system-ui,sans-serif;display:grid;place-items:center}
  .k{display:flex;flex-direction:column;align-items:center;gap:16px;text-align:center;max-width:460px}
  .i{width:64px;height:64px}
  .m{transform-box:fill-box;transform-origin:center;animation:p 1.4s ease-in-out infinite}
  .sx{animation:sx var(--tx) cubic-bezier(.45,0,.55,1) var(--dx) infinite alternate}
  .sy{transform-box:fill-box;transform-origin:center;animation:sy var(--ty) cubic-bezier(.45,0,.55,1) var(--dy) infinite alternate,sn var(--ts) cubic-bezier(.45,0,.55,1) var(--ds) infinite alternate}
  @keyframes sx{from{translate:calc(var(--ax)*-1) 0}to{translate:var(--ax) 0}}
  @keyframes sy{from{translate:0 calc(var(--ay)*-1)}to{translate:0 var(--ay)}}
  @keyframes sn{from{scale:.92}to{scale:1.08}}
  small{opacity:.7;font-size:13px;white-space:pre-wrap;line-height:1.55}
  button{font:inherit;font-size:14px;color:inherit;background:transparent;cursor:pointer;
    border:1px solid currentColor;border-radius:8px;padding:7px 18px;opacity:.85}
  button:hover{opacity:1}
  button:focus-visible{outline:2px solid ${nativeTheme.shouldUseDarkColors ? "#da7250" : "#c35834"};outline-offset:2px}
  button:disabled{opacity:.5;cursor:default}
  /* Sistem başlık şeridi yok: üst satır sürüklenir, düğme sürüklenmez (title-bar.cjs). */
  body::before{content:"";position:fixed;inset:0 0 auto 0;height:${TITLE_HEIGHT}px;-webkit-app-region:drag;app-region:drag;pointer-events:none}
  button{-webkit-app-region:no-drag;app-region:no-drag}
  @keyframes p{50%{opacity:.35;transform:scale(.72)}}
  @media (prefers-reduced-motion:reduce){.m,.sx,.sy{animation:none}}
</style>
<div class="k">${markSvg()}<div>${escape(text)}</div><small>${escape(detail)}</small>${retryButton}</div>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

async function healthy() {
  return (await checkHealth(BASE, { timeoutMs: 3000 })) === "hazir";
}

/** Servis çalışmıyorsa start.ps1 ile başlatır (gizli konsolda, penceresiz) ve hazır olmasını bekler. */
async function ensureServices(onWaiting) {
  if (MODE.remote) throw new Error("uzak kipte yerel servis başlatılmaz");
  if (await healthy()) return true;
  onWaiting();
  console.log("[workspace] yerel servis başlatılıyor (start.ps1)");
  const child = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      join(ROOT, "scripts", "start.ps1"),
      "-Sessiz",
    ],
    // detached KULLANMA: konsolsuz (DETACHED_PROCESS) powershell 5.1 hiçbir şey yapmadan 0 ile
    // çıkıyor (2026-10-08 ölçüldü) — servisler hiç başlamıyordu. windowsHide + stdio "ignore" =
    // gizli konsol (CREATE_NO_WINDOW), pencere açmaz; uygulama kapansa da Windows çocuğu öldürmez.
    { cwd: ROOT, stdio: "ignore", windowsHide: true },
  );
  child.unref();
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    if (await healthy()) return true;
  }
  return false;
}

/** Uzak kipte bağlantı: sağlıklıysa sunucuyu açar, değilse "Laptopa ulaşılamıyor" + kendiliğinden dener. */
const RETRY_MS = 5_000;
let retryTimer = null;
let lastErrorPage = "";
async function connectRemote({ force = false } = {}) {
  clearTimeout(retryTimer);
  const status = MODE.error ? "gecersiz" : await checkHealth(BASE);
  if (!win || win.isDestroyed()) return;
  if (status === "hazir") {
    lastErrorPage = "";
    await win.loadURL(BASE).catch(() => {}); // başarısızlığı did-fail-load yakalar
    return;
  }
  const m = remoteErrorText({ base: BASE, error: MODE.error, status });
  const page = statusPage(m.title, m.detail, { button: !MODE.error });
  // Aynı hata sürüyorsa sayfa yeniden yüklenmez (titreme yok, odak düğmede kalır).
  // zorla: başarısız gezinmede Chromium hata sayfası görünür ama getURL() eski sayfayı verir.
  if (force || page !== lastErrorPage || win.webContents.getURL() !== page) {
    lastErrorPage = page;
    await win.loadURL(page).catch(() => {});
  }
  if (!MODE.error) retryTimer = setTimeout(() => void connectRemote(), RETRY_MS);
}

const stateFile = () => join(app.getPath("userData"), "pencere.json");

// Arayüzdeki tema seçimi pencereye de uygulanır ve açılışta hatırlanır (eşleme title-bar.cjs'te).
const themeFile = () => join(app.getPath("userData"), "tema.json");

function applyTheme(theme) {
  const source = THEME_SOURCE[theme];
  if (!source) return;
  activeTheme = theme;
  nativeTheme.themeSource = source;
  windowColors();
}

/** Pencere zemini ve sağ üstteki küçült/büyüt/kapat düğmeleri temanın renginde. */
function windowColors() {
  if (!win || win.isDestroyed()) return;
  win.setBackgroundColor(background());
  if (process.platform !== "darwin")
    win.setTitleBarOverlay(titleOverlay(nativeTheme.shouldUseDarkColors, activeTheme));
}
// "Sistem" seçiliyken Windows teması değişirse de eşlensin.
nativeTheme.on("updated", windowColors);

// Arayüz dili (web lib/dil.ts): sayfa her açılışta ve dil değişince bildirir; durum sayfası, sağ tık
// menüsü ve mini pencere aynı dili kullanır, açılışta son seçim hatırlanır.
const languageFile = () => join(app.getPath("userData"), "dil.json");

function loadLanguage() {
  try {
    selectLanguage(JSON.parse(readFileSync(languageFile(), "utf8")).dil);
  } catch {
    // kayıt yok: varsayılan dil
  }
}

ipcMain.on("dil", (e, language) => {
  if (!isLocal(e.senderFrame?.url ?? "") || activeLanguage() === selectLanguage(language)) return;
  try {
    writeFileSync(languageFile(), JSON.stringify({ dil: activeLanguage() }));
  } catch {
    // yazılamazsa yalnız bu oturumda geçerli
  }
});

function loadTheme() {
  try {
    applyTheme(JSON.parse(readFileSync(themeFile(), "utf8")).tema);
  } catch {
    // kayıt yok: sistem teması
  }
}

// İş bitince masaüstü bildirimi (sayfadaki SonucBildirimi gönderir; yalnız Workspace sayfasından).
const notify = setupNotifications({
  Notification,
  window: () => win,
  icon: process.platform === "win32" ? join(__dirname, "workspace.ico") : undefined,
  // Electron'un yazdığı "Electron.lnk" başlığı ele geçirmesin (shortcut.cjs, notification.cjs).
  clearShortcut: () => clearStray(),
});
// Uzak kipte "Laptopa ulaşılamıyor" sayfasındaki düğme: sağlık denetimi (en çok 4 sn), olmazsa sayfa yenilenir.
// Sunucuya doğrudan gezinmek ad çözülemeyince 10+ sn takılıyordu (2026-12-02 ölçüldü).
ipcMain.on("uzak-yeniden-dene", (e) => {
  if (MODE.remote && String(e.senderFrame?.url ?? "").startsWith("data:"))
    void connectRemote({ force: true });
});
ipcMain.on("bildir", (e, d) => {
  if (isLocal(e.senderFrame?.url ?? "")) notify(d);
});

/**
 * Uygulama kimliği (AUMID) Başlat menüsü ve görev çubuğu kısayollarında da olmalı: sabitli
 * kısayolda yoksa pencere ayrı bir Electron simgesiyle gruplanır, bildirim şeridi de görünmeyebilir.
 * Her açılışta eksik olana yazılır ve geri okunarak doğrulanır (shortcut.cjs).
 */
function shortcutIdentity() {
  if (process.platform !== "win32") return;
  // Ad değişimi (Workspace → Mensyn): eski adlı kısayol yeni ada taşınır, kimlik aşağıda yazılır.
  const moved = migrateShortcutNames({
    shell,
    existsSync,
    renameSync,
    unlinkSync,
    readFileSync,
    copyFileSync,
    pairs: renamePaths({ appData: app.getPath("appData"), desktop: app.getPath("desktop") }),
  });
  for (const r of moved)
    if (r.result === "hata") console.warn(`[kisayol] ad taşınamadı: ${r.from} (${r.error})`);
  const result = writeShortcutIdentity({
    shell,
    existsSync,
    paths: shortcutPaths(app.getPath("appData")),
  });
  for (const r of result)
    if (r.result === "hata") console.warn(`[kisayol] kimlik yazılamadı: ${r.path} (${r.error})`);
  clearStray();
}

/**
 * Bildirim başlığı "Mensyn" kalsın: Başlat menüsünde kimliğimizi taşıyan çıplak electron.exe
 * kısayolu (Electron'un kendiliğinden yazdığı "Electron.lnk") kaldırılır: açılışta, her bildirimden
 * önce ve klasöre yazıldığı an (basiBosIzle).
 */
const startMenuFolder = () => dirname(shortcutPaths(app.getPath("appData"))[0]);

function clearStray() {
  if (process.platform !== "win32") return;
  const deleted = clearStrayShortcut({
    shell,
    readdirSync,
    unlinkSync,
    folder: startMenuFolder(),
  });
  for (const path of deleted) console.warn(`[kisayol] başıboş Electron kısayolu kaldırıldı: ${path}`);
}

ipcMain.on("tema", (_e, theme) => {
  if (!THEME_SOURCE[theme]) return;
  applyTheme(theme);
  try {
    writeFileSync(themeFile(), JSON.stringify({ tema: theme }));
  } catch {
    // yazılamazsa yalnız bu oturumda geçerli
  }
});

function loadBounds() {
  try {
    return JSON.parse(readFileSync(stateFile(), "utf8"));
  } catch {
    return { width: 1500, height: 920, maximized: false };
  }
}

function saveBounds(win) {
  try {
    const maximized = win.isMaximized();
    const b = maximized ? loadBounds() : win.getBounds();
    writeFileSync(stateFile(), JSON.stringify({ ...b, maximized }));
  } catch {
    // pencere durumu kaydedilemezse önemli değil
  }
}

let win = null;

const ICON =
  process.platform === "win32"
    ? join(__dirname, "workspace.ico")
    : join(ROOT, "apps", "web", "public", "ikon-512.png");

/**
 * Logo değişince (ikon/ikon_uret.py) açık pencerenin ve görev çubuğunun simgesi yeniden yüklenir:
 * Electron simgeyi pencere açılırken bir kez okur, yeniden başlatmadan eskisi kalırdı.
 */
function watchIcon() {
  let wait = null;
  try {
    watch(dirname(ICON), (_event, name) => {
      if (name !== basename(ICON)) return;
      clearTimeout(wait);
      wait = setTimeout(() => {
        if (win && !win.isDestroyed() && existsSync(ICON)) win.setIcon(ICON);
      }, 500);
    });
  } catch {
    // izlenemezse simge bir sonraki açılışta yenilenir
  }
}

async function createWindow() {
  const bounds = loadBounds();
  win = new BrowserWindow({
    ...bounds,
    minWidth: 900,
    minHeight: 600,
    title: "Mensyn",
    // Windows'ta çok boyutlu .ico: görev çubuğunda 16/32 px için ayrı çizilmiş katmanlar kullanılır.
    icon: ICON,
    backgroundColor: background(),
    // Windows'un ayrı başlık şeridi yok; pencere düğmeleri uygulamanın üst satırında (title-bar.cjs).
    ...windowFrame({
      platform: process.platform,
      dark: nativeTheme.shouldUseDarkColors,
      theme: activeTheme,
    }),
    autoHideMenuBar: true,
    show: false,
    // Arka planda/küçültülmüşken de sesli mod (dinleme ve seslendirme) sürsün.
    webPreferences: {
      spellcheck: false,
      backgroundThrottling: false,
      // Sesli mod köprüsü (mini görselleştirici); bağlam yalıtımı açık kalır.
      preload: join(__dirname, "preload.cjs"),
    },
  });
  if (bounds.maximized) win.maximize();
  // Odak başka penceredeyken sesli mod açıksa sağ altta ince mini gösterge.
  setupMini(win);
  // Arkada ağır iş varken görev çubuğu simgesinde ilerleme (nazik sırası).
  const stopTaskbar = setupTaskbar({ window: () => win, base: BASE });
  // Windows kapanırken koordinatöre "bilgisayar kapandı" işareti (açılışta devam mesajının metni).
  // Uzak kipte yok: işaret sunucunun veri klasörüne yazılmalı; bu bilgisayarın kapanması sunucuyu etkilemez.
  if (!MODE.remote)
    watchShutdown({
      window: win,
      powerMonitor,
      dbPath: readEnvValue("DB_PATH", join(dirname(ROOT), "veri", "workspace.db")),
    });
  win.once("ready-to-show", () => win.show());
  // Küçültülmüş/gizli pencerede başlıktaki sistem göstergesinin akışı dursun (window-visible.cjs).
  watchVisibility(win);
  win.on("close", () => saveBounds(win));
  win.on("closed", () => {
    clearTimeout(retryTimer);
    stopTaskbar();
    win = null;
  });

  const wc = win.webContents;
  // Dış bağlantılar varsayılan tarayıcıda; Workspace sayfaları pencerede kalır.
  wc.setWindowOpenHandler(({ url }) => {
    if (isLocal(url)) return { action: "allow" };
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (event, url) => {
    if (!isLocal(url) && !url.startsWith("data:")) {
      event.preventDefault();
      if (/^https?:/.test(url)) void shell.openExternal(url);
    }
  });
  // Sesli yazma (mikrofon) ve bildirimler yalnızca Workspace sayfalarına.
  wc.session.setPermissionRequestHandler((contents, permission, done) => {
    done(
      isLocal(contents.getURL()) &&
        ["media", "notifications", "clipboard-sanitized-write"].includes(permission),
    );
  });
  // İzin sorguları da (navigator.permissions) aynı kurala uyar: mikrofon izni kalıcıdır, her
  // açılışta sorulmaz.
  wc.session.setPermissionCheckHandler(
    (_contents, permission, origin) =>
      isLocal(`${origin}/`) &&
      ["media", "notifications", "clipboard-sanitized-write"].includes(permission),
  );
  // Terminal kısayollarıyla (Ctrl+R, Ctrl+L…) çakışmayanlar: F5 yenile, Ctrl+= / Ctrl+- / Ctrl+0 yakınlaştır.
  wc.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const zoom = wc.getZoomLevel();
    if (input.key === "F5") {
      // Uzak kipte hata sayfasında F5 sunucuyu yeniden dener.
      if (MODE.remote && !isLocal(wc.getURL())) void connectRemote();
      else wc.reload();
    } else if (input.control && (input.key === "=" || input.key === "+"))
      wc.setZoomLevel(zoom + 0.5);
    else if (input.control && input.key === "-") wc.setZoomLevel(zoom - 0.5);
    else if (input.control && input.key === "0") wc.setZoomLevel(0);
    else if (input.control && input.shift && input.key.toLowerCase() === "i") wc.toggleDevTools();
    else return;
    event.preventDefault();
  });
  wc.on("context-menu", (_event, params) => {
    const items = [];
    if (params.selectionText) items.push({ role: "copy", label: m().copy });
    if (params.isEditable || params.selectionText === "")
      items.push({ role: "paste", label: m().paste });
    if (params.linkURL && !isLocal(params.linkURL))
      items.push({ label: m().openInBrowser, click: () => shell.openExternal(params.linkURL) });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });

  if (MODE.remote) {
    // Sayfa yüklenemezse (laptop uykuda, ağ koptu, F5'te sunucu yok) hata sayfası ve yeniden deneme.
    wc.on("did-fail-load", (_e, code, _description, url, mainFrame) => {
      if (mainFrame && code !== -3 && isLocal(url)) void connectRemote({ force: true });
    });
    await win.loadURL(statusPage(m().connectingToLaptop));
    return connectRemote();
  }

  const ok = await ensureServices(() => win?.loadURL(statusPage(m().starting)));
  if (!win) return;
  if (ok) await win.loadURL(BASE);
  else
    await win.loadURL(
      statusPage(
        m().startFailed,
        m().startFailedDetail(readEnvValue("LOG_DIR", join(ROOT, "logs"))),
      ),
    );
  // Hata sayfasında F5: servisi yeniden denetle.
  if (!ok)
    wc.once("did-start-loading", () => {
      void ensureServices(() => {}).then((again) => again && win?.loadURL(BASE));
    });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Bildirim etkinleştirici CLSID'si AUMID'den önce ve sabit: verilmezse Electron her açılışta yenisini
  // üretip kayıt defterine ekler; kısayollarımız da aynısını taşır (shortcut.cjs).
  if (process.platform === "win32") app.setToastActivatorCLSID(NOTIFICATION_CLSID);
  app.setAppUserModelId(IDENTITY);
  Menu.setApplicationMenu(null);
  app.on("second-instance", () => {
    if (!win) return void createWindow();
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    loadTheme();
    loadLanguage();
    shortcutIdentity();
    // Electron kısayolu bildirimden saniyeler sonra da yazabilir: yazıldığı an kaldırılır.
    if (process.platform === "win32") {
      const stopWatching = watchStray({ watch, folder: startMenuFolder(), clear: clearStray });
      app.on("will-quit", stopWatching);
    }
    watchIcon();
    // Sistem genelinde PageUp sesli modu açar, PageDown kapatır (voice-shortcut.cjs). Yalnız sayfa
    // sesli mod girişlerinin açık olduğunu bildirince kaydedilir (kurulum `ozellikler.sesliMod`).
    const shortcut = voiceShortcutControl({ globalShortcut, window: () => win });
    ipcMain.on("sesli-kisayol", (e, open) => {
      if (win && e.sender === win.webContents) shortcut.set(open === true);
    });
    app.on("will-quit", () => shortcut.release());
    return createWindow();
  });
  // Pencere kapanınca uygulama kapanır; servis ve ekip arka planda (uzak kipte sunucuda) sürer.
  app.on("window-all-closed", () => app.quit());
}
