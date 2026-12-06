// Yapılacaklar panosu (2026-11-14): GET bütün kartlar, POST yeni kart (Enter ile hızlı ekleme).
import { NextResponse } from "next/server";
import { z } from "zod";
import { TodoError, todoAdd, todoList } from "@workspace/db";
import { TODO_COLUMNS } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  title: z.string().max(400),
  note: z.string().max(2000).nullish(),
  project: z.string().max(100).nullish(),
  date: z.string().max(20).nullish(),
  column: z.enum(TODO_COLUMNS).optional(),
});

export function GET() {
  return NextResponse.json({ cards: todoList(getDb()) });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  try {
    return NextResponse.json({ card: todoAdd(getDb(), parsed.data) });
  } catch (e) {
    if (e instanceof TodoError)
      return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
