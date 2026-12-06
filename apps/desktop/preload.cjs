// Ana pencere ön yükleyicisi: sayfaya sesli mod ve tema köprüsünü açar (bağlam yalıtımı açık).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("workspaceMasaustu", {
  /** Pencerede sistem başlık şeridi yok (title-bar.cjs): sayfa üst satırı sürükleme bölgesi olur. */
  pencere: "cercevesiz",
  /** Sesli mod durumu ve ses düzeyi (mini görselleştirici için). */
  sesDurumu: (d) => ipcRenderer.send("ses-durumu", d),
  /** Tema seçimi ("sistem" | "acik" | "koyu"): pencere zemini ve başlık rengi eşlensin. */
  temaAyarla: (theme) => ipcRenderer.send("tema", theme),
  /** Arayüz dili ("en" | "tr"): durum sayfası, sağ tık menüsü ve mini pencere aynı dilde olsun. */
  dilAyarla: (language) => ipcRenderer.send("dil", language),
  /** İş bitince masaüstü bildirimi: { baslik, proje }. */
  bildir: (d) => ipcRenderer.send("bildir", d),
  /** Uzak kip hata sayfası: sunucuya yeniden bağlanmayı dene. */
  yenidenDene: () => ipcRenderer.send("uzak-yeniden-dene"),
  /** Pencere görünür mü (küçültülmüş/gizli → false): sistem göstergesi akışı durur; bırakma fonksiyonu döner. */
  onPencereGorunur: (fn) => {
    const listen = (_e, v) => fn(Boolean(v));
    ipcRenderer.on("pencere-gorunur", listen);
    return () => ipcRenderer.removeListener("pencere-gorunur", listen);
  },
  /** Bildirime tıklanınca açılacak sohbet (proje slug'ı ya da null = Genel); bırakma fonksiyonu döner. */
  onBildirimAc: (fn) => {
    const listen = (_e, project) => fn(project);
    ipcRenderer.on("bildirim-ac", listen);
    return () => ipcRenderer.removeListener("bildirim-ac", listen);
  },
  /** PageUp/PageDown sistem kısayolunu tut (true) ya da bırak (false): yalnız sesli mod açıkken. */
  sesliKisayol: (open) => ipcRenderer.send("sesli-kisayol", open === true),
  /** Sistem kısayolundan (PageUp) açma isteği; bırakma fonksiyonu döner. */
  onSesAc: (fn) => {
    const listen = () => fn();
    ipcRenderer.on("ses-ac", listen);
    return () => ipcRenderer.removeListener("ses-ac", listen);
  },
  /** Mini pencereden ya da sistem kısayolundan (PageDown) kapatma isteği; bırakma fonksiyonu döner. */
  onSesKapat: (fn) => {
    const listen = () => fn();
    ipcRenderer.on("ses-kapat", listen);
    return () => ipcRenderer.removeListener("ses-kapat", listen);
  },
});
