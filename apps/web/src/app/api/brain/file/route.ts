// Beyin dosyası: GET `?id=` içerik + ETag; PUT `?id=` `{ markdown, note? }` + If-Match → yedek, yerinde yazım,
// yalnız o dosyaya commit. Arada dışarıda değişmişse 409 ve güncel içerik (taslak istemcide kalır).
import { NextResponse } from "next/server";
import { readBrainFile, writeBrainFile } from "@workspace/shared/brain-files";
import { brainContext, ifMatchOf, noStore } from "@/lib/brain-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  const ctx = brainContext();
  if (!ctx) return NextResponse.json({ error: "no-root" }, { status: 500 });
  const id = new URL(request.url).searchParams.get("id");
  const f = readBrainFile(ctx, id);
  if (!f) return NextResponse.json({ error: "not-found" }, { status: 404 });
  return NextResponse.json(f, { headers: { ...noStore, etag: `"${f.version}"` } });
}

export async function PUT(request: Request) {
  const ctx = brainContext();
  if (!ctx) return NextResponse.json({ error: "no-root" }, { status: 500 });
  const id = new URL(request.url).searchParams.get("id");
  const body = (await request.json().catch(() => null)) as {
    markdown?: unknown;
    note?: unknown;
  } | null;
  const r = writeBrainFile(ctx, id, body?.markdown, {
    ifMatch: ifMatchOf(request),
    ...(typeof body?.note === "string" ? { note: body.note } : {}),
  });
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
