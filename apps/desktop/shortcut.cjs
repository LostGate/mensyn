"use strict";
// Windows kısayollarına uygulama kimliği (AUMID) yazma.
//
// Windows, açık pencereyi görev çubuğundaki sabitli kısayolla AUMID üzerinden eşler. Sabitli
// kısayolda kimlik yoksa Windows electron.exe yolundan kendi kimliğini türetir; pencere "Mensyn"
// kimliğiyle açıldığı için ayrı bir grup (ayrı Electron simgesi) olur. Bildirim şeridi de Başlat
// menüsü kısayolundaki kimliğe bağlıdır. Bu yüzden iki kısayol da aynı kimliği taşımalıdır.
//
// Bildirim etkinleştiricisi (2026-12-03, laptopta ölçüldü): Electron 44 süreç başına ilk bildirim
// gösteriminde zaman zaman Başlat menüsüne exe'nin ürün adıyla "Electron.lnk" yazar (çıplak
// electron.exe, AUMID'imiz, etkinleştirici CLSID); Windows aynı kimlikli iki kısayoldan onu seçince
// bildirim başlığında "Electron" ve Electron simgesi görünür. Bu kısayol basiBosKisayolTemizle ile
// kaldırılır. CLSID sabittir (main.cjs AUMID'den önce verir; verilmezse Electron her açılışta yenisini
// üretip kayıt defterine ekler) ve kısayollarımıza da yazılır (bildirime tıklama etkinleştirmesi).

const { join } = require("node:path");

const IDENTITY = "Mensyn";
/** Ad değişiminden önceki kimlik (2026-12-06, Workspace → Mensyn): başıboş kısayol temizliği bunu da tanır. */
const LEGACY_IDENTITIES = ["Workspace"];
/** Kısayol dosyası adı: Başlat menüsü ve bildirim başlığında görünen ad budur. */
const SHORTCUT_NAME = "Mensyn.lnk";
const LEGACY_SHORTCUT_NAME = "Workspace.lnk";
const SHORTCUT_DESCRIPTION = "Mensyn — yapay zekâ ekibi";
/** Bildirim etkinleştirici CLSID'si (sabit; ad değişiminde de aynı kaldı). */
const NOTIFICATION_CLSID = "{621B9EDE-055A-4354-AA79-8F09293DADD7}";

const sameClsid = (a, b) => String(a ?? "").toUpperCase() === String(b ?? "").toUpperCase();

const startMenuDir = (appData) => join(appData, "Microsoft", "Windows", "Start Menu", "Programs");
const taskbarDir = (appData) =>
  join(appData, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar");

/**
 * Kimliği taşıması gereken kısayollar: Başlat menüsü ve görev çubuğuna sabitlenmiş kopya. Görev
 * çubuğundaki eski adlı kopya yeniden adlandırılmaz (sabitleme dosya adına bağlı, kopabilir); yalnız
 * kimliği güncellenir.
 */
function shortcutPaths(appData) {
  return [
    join(startMenuDir(appData), SHORTCUT_NAME),
    join(taskbarDir(appData), SHORTCUT_NAME),
    join(taskbarDir(appData), LEGACY_SHORTCUT_NAME),
  ];
}

/**
 * Ad göçü yapılacak kısayollar: Başlat menüsü ve masaüstündeki eski "Workspace.lnk" → "Mensyn.lnk".
 * Başlat menüsü önce gelir: masaüstündeki işaretçi kısayol onun yeni kopyasıyla değiştirilir.
 */
function renamePaths({ appData, desktop }) {
  const startMenu = {
    from: join(startMenuDir(appData), LEGACY_SHORTCUT_NAME),
    to: join(startMenuDir(appData), SHORTCUT_NAME),
  };
  if (!desktop) return [startMenu];
  return [
    startMenu,
    {
      from: join(desktop, LEGACY_SHORTCUT_NAME),
      to: join(desktop, SHORTCUT_NAME),
      pointerSource: startMenu.to,
    },
  ];
}

const utf16 = (text) => Buffer.from(text, "utf16le");

/**
 * Başlat menüsünden masaüstüne sürüklenen kısayol (2026-12-06, PC'de ölçüldü): hedefi exe değil Başlat
 * menüsündeki "Workspace.lnk"; Electron hedefi boş okur. Eski kısayol yeniden adlandırılınca bu kopar.
 */
function isStartMenuPointer(info, bytes) {
  if (String(info?.target ?? "") || !bytes) return false;
  return bytes.includes(utf16("Start Menu")) && bytes.includes(utf16(LEGACY_SHORTCUT_NAME));
}

/**
 * Eski adlı kısayolu yeni ada taşır (2026-12-06, Workspace → Mensyn). Dosya yeniden adlandırılır,
 * hedef/simge/kimlik özellikleri aynen kalır; açıklama yeni ada çekilir. Yalnız bu uygulamayı açan
 * kısayol taşınır; yeni adlı kısayol zaten varsa eski kopya silinir (iki giriş kalmasın). Masaüstündeki
 * Başlat menüsü işaretçisi (`pointerSource` verilen çift) yeni Başlat menüsü kısayolunun kopyasıyla
 * değiştirilir. Her çift için sonucu döndürür: "yok" | "baska" | "tasindi" | "silindi" | "kopyalandi" | "hata".
 */
function migrateShortcutNames({
  shell,
  existsSync,
  renameSync,
  unlinkSync,
  readFileSync,
  copyFileSync,
  pairs,
}) {
  return pairs.map(({ from, to, pointerSource }) => {
    if (!existsSync(from)) return { from, to, result: "yok" };
    try {
      const info = shell.readShortcutLink(from);
      if (!isOurShortcut(info)) {
        const pointer =
          pointerSource &&
          readFileSync &&
          copyFileSync &&
          isStartMenuPointer(info, readFileSync(from));
        if (!pointer || !existsSync(pointerSource)) return { from, to, result: "baska" };
        if (!existsSync(to)) copyFileSync(pointerSource, to);
        unlinkSync(from);
        return { from, to, result: "kopyalandi" };
      }
      if (existsSync(to)) {
        unlinkSync(from);
        return { from, to, result: "silindi" };
      }
      renameSync(from, to);
      try {
        shell.writeShortcutLink(to, "update", { description: SHORTCUT_DESCRIPTION });
      } catch {
        // açıklama yazılamazsa ad yine de değişti
      }
      return { from, to, result: "tasindi" };
    } catch (e) {
      return { from, to, result: "hata", error: e instanceof Error ? e.message : String(e) };
    }
  });
}

/** Kısayol bu uygulamayı mı açıyor: hedef electron.exe, argüman apps\desktop klasörü. */
function isOurShortcut(info) {
  const target = String(info?.target ?? "").toLowerCase();
  const arg = String(info?.args ?? "")
    .toLowerCase()
    .replace(/\//g, "\\");
  return target.endsWith("\\electron.exe") && /apps\\desktop\\?"?\s*$/.test(arg);
}

/**
 * Var olan ve bu uygulamayı açan her kısayola kimliği ve bildirim CLSID'sini yazar, sonra geri
 * okuyarak doğrular. Başka bir uygulamayı açan aynı adlı kısayola dokunmaz. Her yol için sonucu
 * döndürür: "yok" | "baska" | "zaten" | "yazildi" | "hata".
 */
function writeShortcutIdentity({
  shell,
  existsSync,
  paths,
  identity = IDENTITY,
  clsid = NOTIFICATION_CLSID,
}) {
  return paths.map((path) => {
    if (!existsSync(path)) return { path, result: "yok" };
    try {
      const info = shell.readShortcutLink(path);
      if (!isOurShortcut(info)) return { path, result: "baska" };
      if (info.appUserModelId === identity && sameClsid(info.toastActivatorClsid, clsid))
        return { path, result: "zaten" };
      const ok = shell.writeShortcutLink(path, "update", {
        appUserModelId: identity,
        toastActivatorClsid: clsid,
      });
      const readBack = shell.readShortcutLink(path);
      if (
        ok &&
        readBack.appUserModelId === identity &&
        sameClsid(readBack.toastActivatorClsid, clsid)
      )
        return { path, result: "yazildi" };
      return {
        path,
        result: "hata",
        error: `yazma=${ok}, okunan="${readBack.appUserModelId}" ${readBack.toastActivatorClsid ?? ""}`,
      };
    } catch (e) {
      return { path, result: "hata", error: e instanceof Error ? e.message : String(e) };
    }
  });
}

/**
 * Başlat menüsünde kimliğimizi taşıyan başıboş Electron kısayolları (2026-12-03): Electron 44'ün
 * bildirim etkinleştiricisi "Electron.lnk" (exe'nin ürün adı) kısayolunu çıplak electron.exe'ye,
 * argümansız ve o anki AUMID ile yazıp günceller. Windows aynı kimlikli iki kısayoldan bunu seçince
 * bildirim başlığında "Electron" ve Electron simgesi görünür. Ölçüt dar: kendi kısayolumuz değil, hedef
 * electron.exe, argüman yok, kimlik bizimki (ya da ad değişiminden önceki kimlik). Başka uygulamanın kısayoluna dokunulmaz.
 */
function strayShortcuts({ shell, readdirSync, folder, identity = IDENTITY }) {
  const identities = new Set([identity, ...LEGACY_IDENTITIES]);
  const ownNames = new Set([SHORTCUT_NAME, LEGACY_SHORTCUT_NAME].map((n) => n.toLowerCase()));
  let names = [];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names
    .filter((name) => /\.lnk$/i.test(name) && !ownNames.has(name.toLowerCase()))
    .map((name) => join(folder, name))
    .filter((path) => {
      try {
        const b = shell.readShortcutLink(path);
        return (
          String(b?.target ?? "")
            .toLowerCase()
            .endsWith("\\electron.exe") &&
          !String(b?.args ?? "").trim() &&
          identities.has(b?.appUserModelId)
        );
      } catch {
        return false;
      }
    });
}

/** Başıboş kısayolları kaldırır; kaldırılanların yollarını döndürür (kaldırılamayan atlanır). */
function clearStrayShortcut({ shell, readdirSync, unlinkSync, folder, identity = IDENTITY }) {
  return strayShortcuts({ shell, readdirSync, folder, identity }).filter((path) => {
    try {
      unlinkSync(path);
      return true;
    } catch {
      return false;
    }
  });
}

/**
 * Başlat menüsü klasörünü izler; bir .lnk yazılınca kısa bir beklemeden sonra (Electron önce dosyayı,
 * sonra özelliklerini yazar) `temizle` çağrılır. Electron kısayolu bildirimden saniyeler sonra da
 * yazabilir; Windows'un uygulama listesi silmeyi geç fark ettiği için hemen kaldırılması gerekir.
 * İzleme kurulamazsa sessizce geçer. Kapatma işlevi döner.
 */
function watchStray({
  watch,
  folder,
  clear,
  schedule = setTimeout,
  cancel = clearTimeout,
  ms = 400,
}) {
  let pending = null;
  let watcher = null;
  try {
    watcher = watch(folder, (_event, name) => {
      if (name && !/\.lnk$/i.test(String(name))) return;
      if (pending) cancel(pending);
      pending = schedule(() => {
        pending = null;
        clear();
      }, ms);
    });
    watcher.on?.("error", () => {});
  } catch {
    // klasör yoksa ya da izlenemiyorsa açılış ve bildirim öncesi temizlik yeter
  }
  return () => {
    if (pending) cancel(pending);
    watcher?.close();
  };
}

module.exports = {
  watchStray,
  IDENTITY,
  LEGACY_IDENTITIES,
  SHORTCUT_NAME,
  LEGACY_SHORTCUT_NAME,
  SHORTCUT_DESCRIPTION,
  NOTIFICATION_CLSID,
  shortcutPaths,
  renamePaths,
  isStartMenuPointer,
  migrateShortcutNames,
  isOurShortcut,
  writeShortcutIdentity,
  strayShortcuts,
  clearStrayShortcut,
};
