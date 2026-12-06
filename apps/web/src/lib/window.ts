// Electron penceresi çerçevesiz mi (desktop/preload.cjs → workspaceMasaustu.pencere). İlk boyamadan
// önce <html data-pencere> yazılır: sürükleme bandı ve sağ üstteki pencere düğmelerinin boşluğu
// (globals.css, cercevesiz:) yalnız orada etkin; tarayıcı ve telefon görünümü değişmez.
export const windowScript = `try{var p=window.workspaceMasaustu&&window.workspaceMasaustu.pencere;if(p==="cercevesiz")document.documentElement.dataset.pencere=p}catch(e){}`;
