// Gündem odağı: kullanıcının şu an neye yoğunlaştığı.
// GET: odak + tek kısa cümle (ekranda ve sesli modda koordinatörün okuduğu metin; yol, kod, numara içermez).
// PUT {project}: kullanıcı düzeltti (proje null = "belirli bir odak yok"); seçim sabitlenir ve öğrenilir.
// DELETE: sabitlemeyi kaldırır, odak yeniden kendiliğinden çıkarılır.
import { NextResponse } from "next/server";
import { z } from "zod";
import { agendaFocus, agendaFocusFix, agendaFocusFree } from "@workspace/db";
import { focusSentence, type Focus } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" };

const answer = (focus: Focus, status = 200) =>
  NextResponse.json({ focus, sentence: focusSentence(focus) }, { status, headers: NO_STORE });

export function GET() {
  return answer(agendaFocus(getDb()));
}

const schema = z.object({ project: z.string().min(1).max(120).nullable() });

export async function PUT(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const focus = agendaFocusFix(getDb(), parsed.data.project);
  if (!focus) return NextResponse.json({ error: apiError.noProject }, { status: 404 });
  return answer(focus);
}

export function DELETE() {
  return answer(agendaFocusFree(getDb()));
}
