"use strict";
// Sesli mod için sistem genelinde kısayol: PageUp açar, PageDown kapatır. Yalnız sesli mod girişleri
// açıkken (kurulum `ozellikler.sesliMod`) tutulur; sayfa köprüden bildirir (sesliKisayolDenetimi).
//
// globalShortcut tuşu Workspace arkada ya da simge durumundayken de yakalar ve başka uygulamalara
// (Workspace'in kendi sayfasına da) iletmez. Aç ve kapat ayrıdır: açıkken PageUp, kapalıyken PageDown
// hiçbir şey yapmaz (karar sayfada, sesli modun gerçek durumuna göre verilir). Pencere öne getirilmez;
// Ctrl+Shift+Boşluk da odağa dokunmuyor.

const SHORTCUTS = [
  { accelerator: "PageUp", channel: "ses-ac" },
  { accelerator: "PageDown", channel: "ses-kapat" },
];

/**
 * Kısayolları kaydeder. Başka uygulama tuşu tutuyorsa kayıt başarısız olur; çökmez, loglar.
 * Kaydedilen tuşları bırakan bir fonksiyon döner.
 */
function setupVoiceShortcut({ globalShortcut, window, log = console }) {
  const registered = [];
  for (const { accelerator, channel } of SHORTCUTS) {
    const send = () => {
      const w = window();
      if (!w || w.isDestroyed() || w.webContents.isDestroyed()) return;
      w.webContents.send(channel);
    };
    let ok = false;
    try {
      ok = globalShortcut.register(accelerator, send);
    } catch (e) {
      log.warn(
        `[sesli-kisayol] ${accelerator} kaydedilemedi: ${e instanceof Error ? e.message : e}`,
      );
      continue;
    }
    if (ok) registered.push(accelerator);
    else
      log.warn(
        `[sesli-kisayol] ${accelerator} kaydedilemedi (başka bir uygulama tutuyor olabilir)`,
      );
  }
  return () => {
    for (const accelerator of registered.splice(0)) {
      try {
        globalShortcut.unregister(accelerator);
      } catch {
        // uygulama kapanırken bırakılamazsa sistem zaten bırakır
      }
    }
  };
}

/**
 * Kısayolları sayfanın isteğine göre tutar: sesli mod girişleri kurulumda kapalıyken (varsayılan)
 * PageUp/PageDown kaydedilmez, başka uygulamalardan çalınmaz. Sayfa `ayarla(true)` deyince kaydeder.
 */
function voiceShortcutControl(deps) {
  let release = null;
  return {
    set(open) {
      if (open && !release) release = setupVoiceShortcut(deps);
      else if (!open && release) {
        release();
        release = null;
      }
    },
    release() {
      release?.();
      release = null;
    },
  };
}

module.exports = { SHORTCUTS, setupVoiceShortcut, voiceShortcutControl };
