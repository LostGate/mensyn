// Onaylar sayfası verisi (2026-10-08). Tablo koordinatörün migrasyonuyla gelir; web yeni koddan
// önce açılmışsa tablo henüz olmayabilir → okuma sessizce boş döner (rozet, SSE, sayfa kırılmaz).
import { sql } from "drizzle-orm";
import { extname } from "node:path";
import {
  pendingApprovalSummary,
  pendingApprovalCount,
  approvalList,
  type ApprovalCard,
} from "@workspace/db";
import { resultFileResolve } from "@workspace/shared/sonuc-dosya";
import { getDb } from "./db";

function safe<T>(f: () => T, backup: T): T {
  try {
    return f();
  } catch {
    return backup;
  }
}

export function pendingApproval(): number {
  return safe(() => pendingApprovalCount(getDb()), 0);
}

export function approvalCards(all = true): ApprovalCard[] {
  return safe(() => approvalList(getDb(), { hepsi: all }), []);
}

export function approvalSummaryText(): string {
  return pendingApprovalSummary(approvalCards(false));
}

/** SSE imzası için: kartlarda bir şey değişti mi. */
export function approvalSignature(): string {
  return safe(() => {
    const row = getDb().get<{ s: string }>(
      sql`select count(*) || ':' || coalesce(max(coalesce(processed_at, decided_at, created_at)), '') as s from approval_cards`,
    );
    return row?.s ?? "";
  }, "");
}

const IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif"]);
const VIDEO = new Set([".mp4", ".webm"]);

export type PreviewType = "gorsel" | "video" | "adres" | "dosya" | null;

export function previewType(preview: string | null): PreviewType {
  if (!preview) return null;
  if (/^https?:\/\//i.test(preview)) return "adres";
  const ext = extname(preview).toLowerCase();
  if (IMAGE.has(ext)) return "gorsel";
  if (VIDEO.has(ext)) return "video";
  return "dosya";
}

/** Önizleme dosyası yalnız çalışma alanının izinli klasörlerinden sunulur. */
export function previewFile(preview: string | null): string | null {
  const type = previewType(preview);
  if (type !== "gorsel" && type !== "video") return null;
  const root = process.env.WORKSPACE_ROOT;
  if (!root) return null;
  // Workspace kökünün tamamı (gizli dosyalar hariç; gerçek yol ve kaçış denetimi sonuc-dosya.ts'te).
  return resultFileResolve(preview, root);
}

export const CONTENT_TYPE: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};
