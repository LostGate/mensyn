// "Sakla" işareti: işaretli teslim arşive taşınmaz. GET işaretli anahtarları, POST tek dosyayı değiştirir.
import { NextResponse } from "next/server";
import { z } from "zod";
import { keepAdjust, stored } from "@workspace/shared/teslim-arsivi";
import { currentData, resolveDelivery } from "@/lib/deliveries";
import { sameOrigin } from "@/lib/origin";
import { getDeliveryRoots } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  project: z.string().min(1).max(64),
  path: z.string().min(1).max(1000),
  keep: z.boolean(),
});

export function GET() {
  return NextResponse.json(
    { keys: [...stored(currentData())] },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  if (!request.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const { project, path, keep } = parsed.data;
  if (keep && !resolveDelivery(getDeliveryRoots(), project, path.split("/")))
    return NextResponse.json({ error: apiError.noFile }, { status: 404 });
  keepAdjust(currentData(), `${project}/${path}`, keep);
  return NextResponse.json({ ok: true });
}
