// Dosya geçmişi: GET `?id=` sürüm listesi (git ya da yedek); `&rev=` o sürümün içeriği.
import { NextResponse } from "next/server";
import { brainFileAt, brainHistory } from "@workspace/shared/brain-files";
import { brainContext, noStore } from "@/lib/brain-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  const ctx = brainContext();
  if (!ctx) return NextResponse.json({ error: "no-root" }, { status: 500 });
  const q = new URL(request.url).searchParams;
  const id = q.get("id");
  const rev = q.get("rev");
  if (rev) {
    const markdown = brainFileAt(ctx, id, rev);
    if (markdown === null) return NextResponse.json({ error: "not-found" }, { status: 404 });
    return NextResponse.json({ markdown }, { headers: noStore });
  }
  const entries = brainHistory(ctx, id);
  if (!entries) return NextResponse.json({ error: "not-found" }, { status: 404 });
  return NextResponse.json({ entries }, { headers: noStore });
}
