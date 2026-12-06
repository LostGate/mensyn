// Betik doğrudan mı çalıştırıldı (içe aktarılmadı mı). Node modülün yolunu bağlantı (junction) üzerinden
// gerçek klasöre çözer (`<kök>\system\x.mjs` → `<kök>\core\v0.5.0\x.mjs`), `process.argv[1]`'i çözmez;
// düz karşılaştırma sürüm klasörü düzeninde hep yanlış çıkar ve CLI hiç çalışmaz (Mensyn Aşama 3).
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** @param {string} p */
function real(p) {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
}

/**
 * @param {string} moduleUrl `import.meta.url`
 * @param {string | undefined} [argv1]
 */
export function isMainModule(moduleUrl, argv1 = process.argv[1]) {
  if (!argv1) return false;
  const a = real(resolve(argv1));
  const b = real(fileURLToPath(moduleUrl));
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
