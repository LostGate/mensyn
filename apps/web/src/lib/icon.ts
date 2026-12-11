// Uygulama simgesi adresleri. Logo değişince SURUM artırılır: tarayıcı ve Electron önbelleği eski
// simgeyi göstermesin (public/sw.js'deki ?v de aynı değer). Logo: apps/desktop/ikon/OKU.md.
export const ICON_VERSION = "20261210";

export const icon = (path: string) => `${path}?v=${ICON_VERSION}`;
