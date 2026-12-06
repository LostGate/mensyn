// JSON dosyasını yarım okunmayacak biçimde yazar (geçici dosya + yeniden adlandırma). queue.mjs ve
// focus.mjs ortak kullanır. Windows'ta hedefi o an okuyan bir süreç (koordinatör, başka nazik) varsa
// yeniden adlandırma EPERM/EACCES/EBUSY ile reddedilir (2026-11-23: iki `calisma teslim` böyle düştü);
// okuma bitince geçer, bu yüzden kısa artan beklemeyle yeniden denenir.
import { renameSync, rmSync, writeFileSync } from "node:fs";

const TRANSIENT_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Denemeler arası bekleme (ms). Toplamı sıra kilidinin eskime süresinin (30 sn) çok altında kalmalı. */
export const WRITE_RETRY_DELAYS_MS = Object.freeze([10, 20, 40, 80, 160, 250, 250, 250]);

/** Eşzamanlı bekleme (olay döngüsünü durdurur; yalnız kısa süreler için). */
export const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * `veri`yi JSON olarak `f`ye yazar. Geçici kilitte sınırlı sayıda yeniden dener; kilit kalkmazsa ve
 * başka hata kodunda fırlatır, geçici dosya geride kalmaz. `adlandir` ve `bekle` test içindir.
 */
export function writeAtomic(f, data, { rename = renameSync, wait = sleepSync } = {}) {
  const tmp = `${f}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(data));
    for (let i = 0; ; i++) {
      try {
        rename(tmp, f);
        return;
      } catch (e) {
        if (!TRANSIENT_CODES.has(e?.code) || i >= WRITE_RETRY_DELAYS_MS.length) throw e;
        wait(WRITE_RETRY_DELAYS_MS[i]);
      }
    }
  } catch (e) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // temizlik asıl hatayı gizlemesin
    }
    throw e;
  }
}
