// "Kapatacağım": POST hazırlığı arka planda başlatır (`ekip kapanis`), DELETE vazgeçer. İlerleme
// /api/team/progress ile okunur.
import { NextResponse } from "next/server";
import { startShutdown, cancelShutdown } from "@/lib/team-shutdown";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TITLE = { "cache-control": "no-store" };

export function POST() {
  const s = startShutdown();
  return NextResponse.json(s, { status: s.ok ? 202 : 503, headers: TITLE });
}

export function DELETE() {
  const s = cancelShutdown();
  return NextResponse.json(s, { status: s.ok ? 200 : 409, headers: TITLE });
}
