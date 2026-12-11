// Bekleyen referans silmesini geri alır: klasör yerine, INDEX satırı geri döner.
import { NextResponse } from "next/server";
import { z } from "zod";
import { sameOrigin } from "@/lib/origin";
import { undoDelete } from "@/lib/reference-delete";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ id: z.string().min(1).max(64) });

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  if (!request.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const result = undoDelete(parsed.data.id);
  if (!result.ok)
    return NextResponse.json(
      { error: result.neden === "dolu" ? apiError.sameNamedReference : apiError.undoFailed },
      { status: result.neden === "yok" ? 404 : 409 },
    );
  return NextResponse.json({ ok: true, area: result.alan, topic: result.konu });
}
