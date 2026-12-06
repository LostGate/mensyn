// Beyin araması: GET `?q=` dosya adı + içerik (Türkçe harfler katlanır), en çok 40 sonuç.
import { NextResponse } from "next/server";
import { searchBrainFiles } from "@workspace/shared/brain-files";
import { brainContext, noStore } from "@/lib/brain-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  const ctx = brainContext();
  if (!ctx) return NextResponse.json({ error: "no-root" }, { status: 500 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 200);
  return NextResponse.json({ hits: searchBrainFiles(ctx, q) }, { headers: noStore });
}
