// Ekip terminallerini toptan yeniler (ana ekrandaki "Tümünü yenile"): `ekip sifirla hepsi`.
import { NextResponse } from "next/server";
import { refreshWholeTeam } from "@/lib/team-refresh";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST() {
  const result = await refreshWholeTeam();
  return NextResponse.json(result, {
    status: result.ok ? 200 : 503,
    headers: { "cache-control": "no-store" },
  });
}
