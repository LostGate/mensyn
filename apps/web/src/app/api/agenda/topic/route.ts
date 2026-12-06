// Gündem konu defteri: kullanıcı bir maddeyi kapatır ("bitti, bir daha gösterme"), erteler ya da geri alır.
// GET: kapalı ve ertelenmiş konular (Geçmiş'te "Geri al" için).
// POST {action: "kapat"|"ertele", kind, text, source, id?, hours?} | {action: "geri-al", id}
import { NextResponse } from "next/server";
import { z } from "zod";
import { topicLedger, topicPostpone, topicBackGet, topicClose } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" };

export function GET() {
  return NextResponse.json({ topics: topicLedger(getDb()) }, { headers: NO_STORE });
}

const topic = {
  kind: z.enum(["not", "oneri", "onay", "guncelleme"]),
  text: z.string().min(1).max(400),
  source: z.string().max(120).default(""),
  id: z.string().min(1).max(200).optional(),
};

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("kapat"), ...topic }),
  // Erteleme: 1 saat – 30 gün; varsayılan yarın bu saate kadar.
  z.object({
    action: z.literal("ertele"),
    ...topic,
    hours: z.number().min(1).max(720).default(24),
  }),
  z.object({ action: z.literal("geri-al"), id: z.string().min(1).max(200) }),
]);

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const db = getDb();
  const g = parsed.data;
  if (g.action === "geri-al") {
    const ok = topicBackGet(db, g.id);
    return NextResponse.json(ok ? { ok: true } : { ok: false, error: apiError.noRecord }, {
      status: ok ? 200 : 404,
      headers: NO_STORE,
    });
  }
  const input = { kind: g.kind, text: g.text, source: g.source, identity: g.id };
  const record = g.action === "kapat" ? topicClose(db, input) : topicPostpone(db, input, g.hours);
  return NextResponse.json({ ok: true, record }, { headers: NO_STORE });
}
