// Direktör kararı: { karar: "onayla" | "duzelt" | "reddet", not? }. Yalnız kaydedilir; birleştirme,
// yayın, uzmana not ve profile ret satırı koordinatör döngüsünde (onay-isleyici.ts) işlenir.
import { NextResponse } from "next/server";
import { z } from "zod";
import { approvalDecisionVer } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  decision: z.enum(["onayla", "duzelt", "reddet"]),
  note: z.string().max(2000).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  }
  const { id } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  try {
    const card = approvalDecisionVer(getDb(), id, parsed.data.decision, parsed.data.note);
    if (!card) {
      return NextResponse.json({ error: apiError.noCardOrDecided }, { status: 409 });
    }
    return NextResponse.json({ ok: true, status: card.status });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 400 },
    );
  }
}
