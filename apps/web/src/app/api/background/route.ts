// "Arkada ne var" penceresi listesi: nazik ağır işleri (çalışan, sıradaki, bırakan, son biten) ve
// çalışanların arka plan komutları. Yalnız pencere açıkken sorulur (kapalıyken hap /api/throttle/jobs'i okur).
import { NextResponse } from "next/server";
import { backgroundData } from "@/lib/background-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  return NextResponse.json(backgroundData(), { headers: { "cache-control": "no-store" } });
}
