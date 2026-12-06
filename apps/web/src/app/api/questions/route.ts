import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { questions } from "@workspace/db";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Cevap bekleyen sorular. */
export function GET() {
  const db = getDb();
  const rows = db
    .select()
    .from(questions)
    .where(eq(questions.status, "bekliyor"))
    .orderBy(asc(questions.createdAt))
    .all();
  return NextResponse.json({ questions: rows });
}
