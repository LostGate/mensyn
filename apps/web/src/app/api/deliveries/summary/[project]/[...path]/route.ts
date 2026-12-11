// Teslim dosyasının içerik özeti (JSON): docx, pptx, xlsx, zip, ipynb. Üretilemezse 204.
import { submitOrArchive } from "@workspace/shared/teslim-arsivi";
import { currentData } from "@/lib/deliveries";
import { deliverySummary } from "@/lib/delivery-summary";
import { getDeliveryRoots } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  _request: Request,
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
  const summary = await deliverySummary(file);
  if (!summary) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(summary), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, max-age=60",
      "x-content-type-options": "nosniff",
    },
  });
}
