// Sohbet ekleri: Direktör'ün yüklediği dosyalar `veri/yuklemeler/<YYYY-AA>/` altında durur.
// Koordinatör ve ekip (salt okunur) açabilir; web yalnızca bu klasörden sunar.
import { dataPlaceResolve } from "./yerlesim.mjs";
import { basename, dirname, relative, resolve, isAbsolute } from "node:path";

export const UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
/** Çalıştırılabilir/betik dosyaları kabul edilmez. */
export const BLOCKED_UPLOAD = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|lnk|dll|reg|hta)$/i;

export interface Attachment {
  name: string;
  /** Yükleme klasörüne göre göreli yol ("2026-09/…"). */
  path: string;
  size: number;
  mime: string;
}

export function uploadsDir(dbPath: string): string {
  return dataPlaceResolve(dirname(dbPath), "yuklemeler");
}

/** Dosya adını güvenli hâle getirir (yol ayırıcı, denetim karakteri yok; en çok 120 karakter). */
export function safeFileName(name: string): string {
  const cleaned = basename(name.replace(/\\/g, "/"))
    // eslint-disable-next-line no-control-regex -- denetim karakterleri dosya adından bilinçli ayıklanır
    .replace(/[\u0000-\u001f<>:"|?*]/g, "_")
    .replace(/^\.+/, "")
    .trim();
  return (cleaned || "dosya").slice(-120);
}

/** Göreli yolu yükleme klasörü içinde çözer; dışına çıkıyorsa null. */
export function resolveUpload(root: string, rel: string): string | null {
  const full = resolve(root, rel);
  const r = relative(root, full);
  if (!r || r.startsWith("..") || isAbsolute(r)) return null;
  return full;
}

export function isImageMime(mime: string): boolean {
  return /^image\/(png|jpe?g|gif|webp)$/.test(mime);
}
