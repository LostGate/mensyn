// Kartın önizleme görseli/videosu. Workspace kökünün her yerinden (gizli dosyalar hariç,
// sonuc-dosya.ts) ve yalnız görsel/video uzantıları (lib/onaylar.ts onizlemeDosyasi).
// ?g=once → önce görseli, ?g=<n> → n. ek görsel (galeri); yoksa ana önizleme.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { imageList, approvalFind } from "@workspace/db";
import { getDb } from "@/lib/db";
import { CONTENT_TYPE, previewFile } from "@/lib/approvals";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const g = new URL(request.url).searchParams.get("g");
  let path: string | null = null;
  try {
    const card = approvalFind(getDb(), id);
    if (card) {
      const source =
        g === "once"
          ? card.before
          : g !== null
            ? (imageList(card)[Number(g)] ?? null)
            : card.preview;
      path = previewFile(source);
    }
  } catch {
    path = null;
  }
  if (!path) return new Response(apiError.noPreview, { status: 404 });
  return new Response(readFileSync(path), {
    headers: {
      "content-type": CONTENT_TYPE[extname(path).toLowerCase()] ?? "application/octet-stream",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
