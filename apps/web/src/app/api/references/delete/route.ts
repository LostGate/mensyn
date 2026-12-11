// Referansı siler: kalıcı değil; klasör bekleme alanına taşınır, INDEX satırı çıkar, birkaç saniye
// sonra Windows Geri Dönüşüm Kutusu'na gider. Yalnız `<alan>\<konu>` klasörü kabul edilir (yol
// güvenliği `silinecekKlasor`da). Yalnız aynı kökenden gelen JSON isteği.
import { NextResponse } from "next/server";
import { z } from "zod";
import { sameOrigin } from "@/lib/origin";
import { scheduleSend, deleteReference } from "@/lib/reference-delete";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ area: z.string().min(1).max(200), topic: z.string().min(1).max(200) });

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  if (!request.headers.get("content-type")?.includes("application/json"))
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const result = deleteReference(parsed.data.area, parsed.data.topic);
  if (!result.ok)
    return result.neden === "gecersiz"
      ? NextResponse.json({ error: apiError.noReference }, { status: 404 })
      : NextResponse.json({ error: "Silinemedi" }, { status: 500 });
  scheduleSend();
  return NextResponse.json({ ok: true, id: result.kimlik });
}
