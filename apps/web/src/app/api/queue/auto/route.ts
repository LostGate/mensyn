// Otomatik yürütme aç/kapa. Kapalıyken koordinatör kuyruktan yeni görev vermez.
import { NextResponse } from "next/server";
import { z } from "zod";
import { setAutoRun } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ on: z.boolean() });

export async function PUT(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  setAutoRun(getDb(), parsed.data.on);
  return NextResponse.json({ on: parsed.data.on });
}
