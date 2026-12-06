// Mini görselleştirici ön yükleyicisi: durumu alır, odak, kapatma ve sürükleme isteği gönderir.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mini", {
  onDurum: (fn) => ipcRenderer.on("ses-durumu", (_e, d) => fn(d)),
  odakla: () => ipcRenderer.send("mini-odak"),
  kapat: () => ipcRenderer.send("mini-kapat"),
  surukleBasla: () => ipcRenderer.send("mini-surukle-basla"),
  surukle: () => ipcRenderer.send("mini-surukle"),
  surukleBitir: () => ipcRenderer.send("mini-surukle-bitir"),
});
