// Odak modu ("Ben test ediyorum", nazik odak): GET durum, POST aç ({ dk?: 1–240, varsayılan 30;
// açıksa süre yenilenir}), DELETE kapat. Açıkken askıya alınabilen render'lar duraklar, yeni ağır iş
// başlamaz (kullanıcının işi hariç); süre dolunca kendiliğinden kapanır (packages/nazik/odak.mjs).
// F2'deki arayüz anahtarı ve koordinatör (sesli mod: "test edeceğim, arkayı durdur") bunu kullanır.
import { NextResponse } from "next/server";
import { openFocus, closeFocus, readFocus } from "@workspace/nazik/focus.mjs";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TITLE = { "cache-control": "no-store" };

export function GET() {
  return NextResponse.json(readFocus(), { headers: TITLE });
}

export async function POST(request: Request) {
  let body: { dk?: unknown; acan?: unknown } = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: apiError.invalidJson }, { status: 400, headers: TITLE });
  }
  try {
    const opener = typeof body.acan === "string" && body.acan.trim() ? body.acan.trim() : "arayuz";
    return NextResponse.json(openFocus(body.dk, { acan: opener.slice(0, 40) }), { headers: TITLE });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400, headers: TITLE });
  }
}

export function DELETE() {
  const wasOpen = closeFocus();
  return NextResponse.json({ ...readFocus(), acikti: wasOpen }, { headers: TITLE });
}
