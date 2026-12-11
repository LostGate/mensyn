// Yol haritası kaydı (karar / takıldı): Gündem gelen kutusundan "Kapat". Gövde: {id, islem: "kapat"}.
import { NextResponse } from "next/server";
import { z } from "zod";
import { pathRecordClose } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ id: z.string().min(1).max(200), action: z.literal("kapat") });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  try {
    pathRecordClose(getDb(), parsed.data.id);
  } catch {
    return NextResponse.json({ error: apiError.noRecord }, { status: 404 });
  }
  return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
