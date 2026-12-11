// Geri alma durumu: başarısız canlı güncellemede scripts/live-update.ps1 önceki sürümü ana checkout'a
// dokunmadan ayrı klasöre (<kök>\system-rollback) açar, servisleri oradan başlatır ve o klasöre
// rollback.json yazar (scripts/rollback-tree.ps1). Bu süreç o klasörden çalışıyorsa kayıt buradan okunur:
// canlı güncelleme ana checkout'u izler, başarısız hedef kendiliğinden yeniden denenmez (main ilerleyince
// ya da Güncelle ile denenir) ve neden koordinatöre bir kez bildirilir.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./env";

export const ROLLBACK_FILE = "rollback.json";
const NOTIFIED_FILE = "rollback-notified";

export interface RollbackInfo {
  /** Çalışan (geri dönülen) commit. */
  previous: string;
  /** Canlıya alınamayan commit (main o sırada buradaydı). */
  target: string;
  reason: string;
  /** Ana checkout: main burada, değişmeden durur. */
  main: string;
  /** Arayüz de geri alma klasöründen mi çalışıyor. */
  web: boolean;
  time: string;
}

/** Kod klasöründeki geri alma kaydı; yoksa (olağan çalışma) ya da bozuksa null. */
export function readRollback(root: string = repoRoot): RollbackInfo | null {
  try {
    const raw = readFileSync(join(root, ROLLBACK_FILE), "utf8");
    // BOM'lu dosya da okunur (PowerShell 5.1 yazımı).
    const v = JSON.parse(
      raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw,
    ) as Partial<RollbackInfo>;
    if (
      typeof v.previous !== "string" ||
      typeof v.target !== "string" ||
      typeof v.main !== "string"
    )
      return null;
    return {
      previous: v.previous,
      target: v.target,
      main: v.main,
      reason: typeof v.reason === "string" ? v.reason : "",
      web: v.web === true,
      time: typeof v.time === "string" ? v.time : "",
    };
  } catch {
    return null;
  }
}

/** Koordinatöre gidecek tek satırlık bildirim. */
export function rollbackNotice(info: RollbackInfo, lang: "tr" | "en"): string {
  const short = (c: string) => c.slice(0, 7);
  return lang === "tr"
    ? `[workspace] Canlı güncelleme başarısız oldu (${short(info.previous)} → ${short(info.target)}): ${info.reason || "neden kaydedilmedi"}. ` +
        `Önceki sürüm (${short(info.previous)}) ayrı klasörden çalışıyor; main değişmedi, ana checkout temiz, teslimler sürüyor. ` +
        `Düzeltme main'e girince ya da Güncelle'ye basılınca yeniden denenir. Ayrıntı: update.log.`
    : `[workspace] The live update failed (${short(info.previous)} → ${short(info.target)}): ${info.reason || "no reason recorded"}. ` +
        `The previous version (${short(info.previous)}) is running from a separate folder; main was not changed, the main checkout is clean and landing continues. ` +
        `It is retried when a fix lands on main or when Update is pressed. Details: update.log.`;
}

/** Bu geri alma için bildirim gitti mi (kayıt anına göre; yeni geri alma yeniden bildirilir). */
export function rollbackNotified(info: RollbackInfo, root: string = repoRoot): boolean {
  const file = join(root, NOTIFIED_FILE);
  try {
    return existsSync(file) && readFileSync(file, "utf8").trim() === info.time;
  } catch {
    return false;
  }
}

export function markRollbackNotified(info: RollbackInfo, root: string = repoRoot): void {
  writeFileSync(join(root, NOTIFIED_FILE), info.time);
}
