"use strict";
// Pencere görünür mü (2026-12-03, başlık çubuğu sistem göstergesi): küçültülmüş ya da gizli pencerede
// sayfaya "pencere-gorunur" false gider, gösterge sunucudaki örnekleme akışını kapatır. Sesli mod için
// backgroundThrottling kapalı olduğundan sayfanın Page Visibility bilgisi küçültmede değişmez; bu yüzden
// pencere olayları ayrıca iletilir (preload.cjs → onPencereGorunur).

const EVENTS = ["minimize", "restore", "hide", "show"];

/** @param {{ isVisible: () => boolean, isMinimized: () => boolean }} win */
function isWindowVisible(win) {
  return win.isVisible() && !win.isMinimized();
}

/**
 * @param {import("events").EventEmitter & { isDestroyed: () => boolean, isVisible: () => boolean,
 *   isMinimized: () => boolean, webContents: import("events").EventEmitter & { send: (k: string, v: unknown) => void } }} win
 */
function watchVisibility(win) {
  let son = null;
  const notify = (force = false) => {
    if (win.isDestroyed()) return;
    const v = isWindowVisible(win);
    if (!force && v === son) return;
    son = v;
    win.webContents.send("pencere-gorunur", v);
  };
  for (const o of EVENTS) win.on(o, () => notify());
  // Sayfa yeniden yüklenince ilk durumu bilsin (küçültülmüşken yenilenen sayfa akışı açmasın).
  win.webContents.on("did-finish-load", () => notify(true));
}

module.exports = { EVENTS, watchVisibility, isWindowVisible };
