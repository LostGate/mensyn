// Tek kart: PATCH taşı ({ sutun, konum }) ve/veya düzelt (baslik, not, proje, tarih); DELETE sil.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  TodoError,
  todoFind,
  todoFix,
  todoDelete,
  todoMove,
} from "@workspace/db";
import { TODO_COLUMNS } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  column: z.enum(TODO_COLUMNS).optional(),
  location: z.number().int().min(0).max(10_000).optional(),
  title: z.string().max(400).optional(),
  note: z.string().max(2000).nullable().optional(),
  project: z.string().max(100).nullable().optional(),
  date: z.string().max(20).nullable().optional(),
});

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const { id } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const { column, location, ...correction } = parsed.data;
  const db = getDb();
  if (!todoFind(db, id)) return NextResponse.json({ error: apiError.noCard }, { status: 404 });
  try {
    let card = Object.keys(correction).length ? todoFix(db, id, correction) : undefined;
    if (column) card = todoMove(db, id, column, location ?? 0);
    return NextResponse.json({ card: card ?? todoFind(db, id) });
  } catch (e) {
    if (e instanceof TodoError)
      return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}

export async function DELETE(_request: Request, context: Context) {
  const { id } = await context.params;
  return todoDelete(getDb(), id)
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: apiError.noCard }, { status: 404 });
}
