// Ağır iş çıktı günlüğü (2026-12-03, "Arkada ne var" penceresi): sıradaki her nazik işinin stdout ve
// stderr'i terminale aynen giderken `veri\nazik-log\<ms>-<pid>.log` dosyasına da yazılır. Pencere seçili
// işin çıktısını buradan canlı okur; biten işin günlüğü geçmiş kaydında (`log`) adıyla durur.
// Dosya EN_BUYUK_BAYT'ta kesilir; klasörde en yeni SAKLANAN günlük kalır.
import { closeSync, mkdirSync, openSync, readdirSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { dataPath } from "./root.mjs";

export const LOG_DIR = () =>
  (process.env.THROTTLE_LOG ?? process.env.NAZIK_LOG) || dataPath("nazik-log");
/** Tek günlüğün üst sınırı; sonrası yazılmaz (iş sürer, terminal çıktısı etkilenmez). */
export const MAX_BYTES = 16 * 1024 * 1024;
/** Klasörde tutulan en yeni günlük sayısı. */
export const KEPT_LOGS = 60;

const NAME = /^\d+-\d+\.log$/;

/** Günlük adı geçerli mi (yol geçişi yok: yalnız `<ms>-<pid>.log`). */
export const validLogName = (name) => typeof name === "string" && NAME.test(name);

/** Adın tam yolu; geçersiz adda null. */
export function logPath(name, dir = LOG_DIR()) {
  return validLogName(name) ? join(dir, name) : null;
}

/** En yeni `tut` günlük dışındakileri siler (hata işi bozmaz). */
export function deleteOldLogs(dir = LOG_DIR(), keepCount = KEPT_LOGS) {
  try {
    const names = readdirSync(dir)
      .filter((n) => NAME.test(n))
      .sort((a, b) => Number(b.split("-")[0]) - Number(a.split("-")[0]));
    for (const n of names.slice(keepCount)) rmSync(join(dir, n), { force: true });
  } catch {
    // klasör yok ya da kilitli: sonraki işte
  }
}

/**
 * Yeni günlük açar. `yaz` parçayı ekler (sınırda bir kez "kesildi" notu düşer), `kapat` dosyayı kapatır.
 * Açılamazsa null (iş günlüksüz sürer).
 */
export function openLog(pid, { dir = LOG_DIR(), now = Date.now(), sinir: limit = MAX_BYTES } = {}) {
  try {
    mkdirSync(dir, { recursive: true });
    deleteOldLogs(dir, KEPT_LOGS - 1);
    const name = `${now}-${pid}.log`;
    const path = join(dir, name);
    const fd = openSync(path, "a");
    let size = 0;
    let truncated = false;
    let isOpen = true;
    return {
      ad: name,
      path,
      write(part) {
        if (!isOpen || truncated) return;
        const b = typeof part === "string" ? Buffer.from(part) : part;
        try {
          if (size + b.length > limit) {
            writeSync(
              fd,
              `\n… günlük ${Math.round(limit / 1024 / 1024)} MB'ta kesildi; iş sürüyor\n`,
            );
            truncated = true;
            return;
          }
          writeSync(fd, b);
          size += b.length;
        } catch {
          truncated = true;
        }
      },
      close() {
        if (!isOpen) return;
        isOpen = false;
        try {
          closeSync(fd);
        } catch {
          // zaten kapalı
        }
      },
    };
  } catch {
    return null;
  }
}

/** Günlüğün boyutu (yoksa -1). */
export function logSize(path) {
  try {
    return statSync(path).size;
  } catch {
    return -1;
  }
}
