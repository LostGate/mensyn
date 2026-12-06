// Mini sesli mod göstergesi: Workspace odakta değilken sesli mod açıksa ekranın sağ altında (görev çubuğunun
// üstünde, çalışma alanı içinde) ince bir hap; solda sohbetteki noktalı küre küçük hâliyle, yanında durum.
// Tıklanınca Workspace öne gelir; × sesli modu kapatır. Fareyle sürüklenir: bırakılan yer hatırlanır,
// ekranın çalışma alanından taşmaz.
// Odak çalmaz (focusable: false), diğer pencerelerin tıklanmasını yalnızca kendi küçük alanında etkiler.
const { activeLanguage } = require("./texts.cjs");
const { app, BrowserWindow, ipcMain, screen } = require("electron");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { startPosition, limit } = require("./mini-position.cjs");

// Hap 152×32 + çevresinde 8 px gölge payı.
const SIZE = { width: 168, height: 48 };
const positionFile = () => join(app.getPath("userData"), "mini-konum-2.json");

function readPosition() {
  try {
    return JSON.parse(readFileSync(positionFile(), "utf8"));
  } catch {
    return null;
  }
}

function writePosition(k) {
  try {
    writeFileSync(positionFile(), JSON.stringify(k));
  } catch {
    // kayıt yazılamazsa bir sonraki açılış sağ altta başlar
  }
}

function areas() {
  const primary = screen.getPrimaryDisplay();
  return [primary, ...screen.getAllDisplays().filter((d) => d.id !== primary.id)].map(
    (d) => d.workArea,
  );
}

/** Ana pencereye mini görselleştiriciyi bağlar. */
function setupMini(main) {
  let mini = null;
  let open = false;
  /** Sürükleme başındaki imleç ve pencere konumu. */
  let dragState = null;

  const create = () => {
    const { x, y } = startPosition(readPosition(), SIZE, areas());
    mini = new BrowserWindow({
      ...SIZE,
      x,
      y,
      frame: false,
      transparent: true,
      resizable: false,
      movable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      show: false,
      hasShadow: false,
      webPreferences: {
        preload: join(__dirname, "mini-preload.cjs"),
        backgroundThrottling: false,
      },
    });
    mini.setAlwaysOnTop(true, "floating");
    void mini.loadFile(join(__dirname, "mini.html"), { query: { dil: activeLanguage() } });
    mini.on("closed", () => {
      mini = null;
    });
  };

  const update = () => {
    if (main.isDestroyed()) return;
    const goster = open && !main.isFocused();
    if (goster) {
      if (!mini) create();
      if (!mini.isVisible()) mini.showInactive();
    } else if (mini && !open) {
      mini.close();
    } else if (mini?.isVisible()) {
      mini.hide();
    }
  };

  const getStatus = (e, d) => {
    if (e.sender !== main.webContents) return;
    const next = Boolean(d && d.acik);
    if (next !== open) {
      open = next;
      update();
    }
    if (mini && !mini.isDestroyed()) mini.webContents.send("ses-durumu", d);
  };
  const focus = (e) => {
    if (!mini || e.sender !== mini.webContents) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  };
  const close = (e) => {
    if (!mini || e.sender !== mini.webContents) return;
    main.webContents.send("ses-kapat");
  };

  // Sürükleme ana süreçte: imlecin ekran konumu izlenir (pencere imleçten hızlı kaçsa da kopmaz).
  const dragStart = (e) => {
    if (!mini || e.sender !== mini.webContents) return;
    const [x, y] = mini.getPosition();
    dragState = { cursor: screen.getCursorScreenPoint(), x, y };
  };
  const drag = (e) => {
    if (!mini || !dragState || e.sender !== mini.webContents) return;
    const p = screen.getCursorScreenPoint();
    const target = {
      x: dragState.x + p.x - dragState.cursor.x,
      y: dragState.y + p.y - dragState.cursor.y,
    };
    const area = screen.getDisplayNearestPoint(p).workArea;
    const k = limit(target, SIZE, area);
    mini.setPosition(k.x, k.y);
  };
  const dragEnd = (e) => {
    if (!mini || !dragState || e.sender !== mini.webContents) return;
    dragState = null;
    const [x, y] = mini.getPosition();
    writePosition({ x, y });
  };

  ipcMain.on("ses-durumu", getStatus);
  ipcMain.on("mini-odak", focus);
  ipcMain.on("mini-kapat", close);
  ipcMain.on("mini-surukle-basla", dragStart);
  ipcMain.on("mini-surukle", drag);
  ipcMain.on("mini-surukle-bitir", dragEnd);
  for (const event of ["focus", "blur", "minimize", "restore", "hide", "show"])
    main.on(event, update);
  main.on("closed", () => {
    ipcMain.removeListener("ses-durumu", getStatus);
    ipcMain.removeListener("mini-odak", focus);
    ipcMain.removeListener("mini-kapat", close);
    ipcMain.removeListener("mini-surukle-basla", dragStart);
    ipcMain.removeListener("mini-surukle", drag);
    ipcMain.removeListener("mini-surukle-bitir", dragEnd);
    mini?.close();
  });
}

module.exports = { setupMini };
