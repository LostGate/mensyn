// Sonuç ve onay kartındaki dosyaların güvenli çözümü (koordinatör aracı, web dosya yolu ve kart
// önizlemesi ortak). İzinli kök tüm Workspace kökü (2026-12-03, sahip kararı); tek istisna gizli dosyalar
// (gizliYolMu). Bağlantı (junction/symlink) ve ../ kaçışı gerçek yolla reddedilir.
import { registeredPathResolve, placeResolve } from "./yerlesim.mjs";
import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fromArchiveResolveAbsolute } from "./teslim-arsivi";

/**
 * Sunulmayan adlar: ortam/anahtar/kimlik dosyaları, Claude yerel ayarı, veritabanı, sırlar klasörü,
 * terminal sunucusu anahtarı ve push özel anahtarı (eski ve yeni adlarıyla), SSH/npm kimlikleri.
 */
const HIDDEN_NAME =
  /^\.env(\..+)?$|^credentials|^settings\.local\.json$|\.(pem|key|pfx|p12|db|db-wal|db-shm|sqlite|sqlite3)$|secret|private|token|credential|sifre|sirlar|anahtar|^terminal-(sunucusu|server)|^push-key|^id_(rsa|dsa|ecdsa|ed25519)|^\.npmrc$|^\.pgpass$|^\.netrc$/i;

/** Kökten göreli yol parçalarından biri gizli mi (.git klasörünün içi dahil). */
export function isHiddenPath(parts: string[]): boolean {
  return parts.some((p) => p.toLowerCase() === ".git" || HIDDEN_NAME.test(p));
}

function inside(root: string, path: string): string[] | null {
  const r = relative(root, path);
  if (!r || r.startsWith("..") || isAbsolute(r)) return null;
  return r.split(sep);
}

function real(p: string): string | null {
  try {
    return realpathSync.native(p);
  } catch {
    return null;
  }
}

/**
 * Mutlak yol → Workspace kökünde var olan, gizli olmayan dosyanın gerçek yolu; değilse null.
 * `workspaceRoot` <kök>.
 */
export function resultFileResolve(path: unknown, workspaceRoot: string): string | null {
  if (typeof path !== "string" || !path.trim() || path.length > 1000 || !isAbsolute(path))
    return null;
  let full = resolve(path);
  // Arşive taşınmış teslimin eski yolu: arşivdeki karşılığına yönlenir.
  if (!existsSync(full)) {
    // Taşımadan önce kaydedilmiş yol (veri\…, teslim\…): yeni düzendeki yeri
    const moved = registeredPathResolve(full, workspaceRoot);
    const archive =
      moved !== full
        ? moved
        : fromArchiveResolveAbsolute(placeResolve(workspaceRoot, "veri"), full);
    if (!archive) return null;
    full = archive;
  }
  const realPath = real(full);
  const rootReal = real(workspaceRoot);
  if (!realPath || !rootReal) return null;
  const parts = inside(rootReal, realPath);
  if (!parts || isHiddenPath(parts)) return null;
  // İstenen yolun kendisi de gizli adla gelmesin (bağlantıyla adı gizlenen dosya).
  const requested = inside(resolve(workspaceRoot), full);
  if (requested && isHiddenPath(requested)) return null;
  try {
    return statSync(realPath).isFile() ? realPath : null;
  } catch {
    return null;
  }
}

/** İzinli kök (araç açıklaması ve hata metni için). */
export function resultRoots(workspaceRoot: string): string[] {
  return [join(workspaceRoot)];
}
