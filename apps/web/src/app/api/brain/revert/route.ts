// Geri al: POST `?id=` `{ rev }` + If-Match → o sürümün içeriği bugünkü dosyaya yazılır (yeni commit).
import { NextResponse } from "next/server";
import { revertBrainFile } from "@workspace/shared/brain-files";
import { brainContext, ifMatchOf, noStore } from "@/lib/brain-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const ctx = brainContext();
  if (!ctx) return NextResponse.json({ error: "no-root" }, { status: 500 });
  const id = new URL(request.url).searchParams.get("id");
  const body = (await request.json().catch(() => null)) as { rev?: unknown } | null;
  const r = revertBrainFile(ctx, id, body?.rev, { ifMatch: ifMatchOf(request) });
  if (!r.ok) {
    const status =
      r.error === "not-found"
        ? 404
        : r.error === "conflict"
          ? 409
          : r.error === "no-version"
            ? 428
            : 400;
    return NextResponse.json(r, { status, headers: noStore });
  }
  return NextResponse.json(r, { headers: { ...noStore, etag: `"${r.version}"` } });
}
