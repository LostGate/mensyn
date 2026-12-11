// Arşivdeki teslimi eski yerine geri koyar (üzerine yazma yok). Yalnız aynı kökenden JSON isteği.
import { NextResponse } from "next/server";
import { z } from "zod";
import { BackFetchingError, backFetch } from "@workspace/shared/teslim-arsivi";
import { clearDeliveriesCache, currentData, defaultSubmitRecord } from "@/lib/deliveries";
import { sameOrigin } from "@/lib/origin";
import { getDeliveryRoots } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ project: z.string().min(1).max(64), path: z.string().min(1).max(1000) });

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  if (!request.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  try {
    backFetch(
      {
        workspaceRoot: "",
        veri: currentData(),
        roots: getDeliveryRoots(),
        icerikKaydi: defaultSubmitRecord(),
      },
      parsed.data.project,
      parsed.data.path,
    );
  } catch (e) {
    const known = e instanceof BackFetchingError;
    return NextResponse.json(
      { error: known ? e.message : apiError.restoreFailed },
      { status: known ? 409 : 500 },
    );
  } finally {
    clearDeliveriesCache();
  }
  return NextResponse.json({ ok: true });
}
