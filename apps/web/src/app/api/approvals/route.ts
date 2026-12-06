import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { approvals } from "@workspace/db";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Karar bekleyen onaylar. */
export function GET() {
  const db = getDb();
  const rows = db
    .select()
    .from(approvals)
    .where(eq(approvals.status, "bekliyor"))
    .orderBy(asc(approvals.createdAt))
    .all();
  return NextResponse.json({ approvals: rows });
}
