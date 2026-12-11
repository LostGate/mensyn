// Teslim dosyalarını siler: kalıcı değil, Windows Geri Dönüşüm Kutusu'na gönderir. Yalnızca teslim
// klasörleri içindeki dosyalar kabul edilir; biri bile geçersizse hiçbiri silinmez. Yalnızca aynı
// kökenden gelen JSON isteği kabul edilir (başka sitelerin localhost'a istek atmasını engeller).
import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_DELETE, clearDeliveriesCache, resolveDeletions } from "@/lib/deliveries";
import { backToReturnSend } from "@/lib/recycle";
import { sameOrigin } from "@/lib/origin";
import { getDeliveryRoots } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  items: z
    .array(z.object({ project: z.string().min(1).max(64), path: z.string().min(1).max(1000) }))
    .min(1)
    .max(MAX_DELETE),
});

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const paths = resolveDeletions(getDeliveryRoots(), parsed.data.items);
  if (!paths) return NextResponse.json({ error: apiError.noFile }, { status: 404 });
  try {
    await backToReturnSend(paths);
  } catch {
    return NextResponse.json({ error: "Silinemedi" }, { status: 500 });
  } finally {
    clearDeliveriesCache();
  }
  return NextResponse.json({ ok: true, deleted: paths.length });
}
