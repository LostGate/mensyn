// Günlük özet ayarı (kenar çubuğu menüsü): aç/kapa ve saat. Direktör tercihlerinin iki alanı;
// koordinatör her dakika okur.
import { NextResponse } from "next/server";
import { z } from "zod";
import { readSetting, writeSetting } from "@workspace/db";
import { PREFERENCES_KEY, parsePreferences } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const settingSchema = z.object({
  enabled: z.boolean().optional(),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
});

function read() {
  const raw = readSetting(getDb(), PREFERENCES_KEY);
  return parsePreferences(raw);
}

export function GET() {
  const p = read();
  return NextResponse.json(
    { enabled: p.dailySummary, time: p.dailySummaryTime },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function PUT(request: Request) {
  const parsed = settingSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidSetting }, { status: 400 });
  const p = read();
  if (parsed.data.enabled !== undefined) p.dailySummary = parsed.data.enabled;
  if (parsed.data.time !== undefined) p.dailySummaryTime = parsed.data.time;
  const value = JSON.stringify(p);
  writeSetting(getDb(), PREFERENCES_KEY, value);
  return NextResponse.json({ enabled: p.dailySummary, time: p.dailySummaryTime });
}
