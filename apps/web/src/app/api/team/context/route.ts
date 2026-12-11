// Kartın bağlam katmanı: rolün son /context dökümünün tamamı (ızgara, kategori listesi, MCP tools /
// Memory files / Skills listeleri). Terminal sunucusu yeni /context gelince `<ekip>\context-<rol>.json`
// dosyasına yazar; katman açılınca bir kez (ve yeni ölçüm gelince) okunur.
// POST: halka katmanı açılınca döküm yoksa ya da eskiyse ölçtürür (lib/context-measure.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { teamFolder } from "@/lib/team-shutdown";
import { apiError } from "@/lib/strings-api";
import { requestContextMeasure } from "@/lib/context-measure";
import { sameOrigin } from "@/lib/origin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  const role = new URL(request.url).searchParams.get("role") ?? "";
  const folder = teamFolder();
  if (!/^[\w-]{1,64}$/.test(role) || !folder)
    return NextResponse.json({ error: apiError.invalidRole }, { status: 400 });
  try {
    const text = readFileSync(join(folder, `context-${role}.json`), "utf8");
    return new Response(text, {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: apiError.noDump }, { status: 404 });
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: apiError.forbidden }, { status: 403 });
  const role = new URL(request.url).searchParams.get("role") ?? "";
  if (!/^[\w-]{1,64}$/.test(role))
    return NextResponse.json({ error: apiError.invalidRole }, { status: 400 });
  const status = await requestContextMeasure(role, Number(process.env.WEB_PORT ?? 4100));
  return NextResponse.json({ status }, { headers: { "cache-control": "no-store" } });
}
