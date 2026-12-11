// Teslim dosyasının küçük resmi (webp). Görsel, PDF ilk sayfa, video karesi, Office küçük resmi.
// İstemci URL'ye sürüm parametresi ekler; bu yüzden yanıt değişmez kabul edilir. Üretilemezse 204.
import { submitOrArchive } from "@workspace/shared/teslim-arsivi";
import { currentData } from "@/lib/deliveries";
import { thumbnail } from "@/lib/thumbnail-server";
import { getDeliveryRoots } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PERMITTED = new Set([240, 480, 960]);

export async function GET(
  request: Request,
  context: { params: Promise<{ project: string; path: string[] }> },
) {
  const { project, path } = await context.params;
  const decode = (p: string) => {
    try {
      return /%[0-9a-f]{2}/i.test(p) ? decodeURIComponent(p) : p;
    } catch {
      return p;
    }
  };
  const file = submitOrArchive(
    getDeliveryRoots(),
    currentData(),
    decode(project),
    path.map(decode),
  );
  if (!file) return new Response(apiError.noFile, { status: 404 });
  const w = Number(new URL(request.url).searchParams.get("w"));
  const width = PERMITTED.has(w) ? w : 480;
  const result = await thumbnail(file, width);
  if (!result) return new Response(null, { status: 204 });
  const headers: Record<string, string> = {
    "content-type": result.tur,
    "cache-control": "private, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  };
  if (result.sure !== undefined) headers["x-sure"] = String(Math.round(result.sure * 100) / 100);
  return new Response(new Uint8Array(result.veri), { headers });
}
