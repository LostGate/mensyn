// Beyin ağacı: tüm metin dosyaları (kategori, klasör, başlık, değişme zamanı). Beyin sayfası.
import { NextResponse } from "next/server";
import { listBrainFiles } from "@workspace/shared/brain-files";
import { brainContext, noStore } from "@/lib/brain-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  const ctx = brainContext();
  if (!ctx) return NextResponse.json({ error: "no-root" }, { status: 500 });
  return NextResponse.json({ files: listBrainFiles(ctx) }, { headers: noStore });
}
