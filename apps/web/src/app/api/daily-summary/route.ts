// Günlük özet sekmesi (Toplantı > Günlük özet): GET son kart + ayar, POST "Başlat" (öneriyi kuyruğa
// ekler; bütçe doluysa, kart eskiyse ya da öneri başladıysa eklemez). Kartı koordinatör yazar.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  budgetRefresh,
  suggestionStart,
  summaryTrace,
  summaryFilter,
  lastLogSummary,
  readSetting,
} from "@workspace/db";
import { PREFERENCES_KEY, parsePreferences } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" };

export function GET() {
  const db = getDb();
  const p = parsePreferences(readSetting(db, PREFERENCES_KEY));
  const last = lastLogSummary(db);
  // Bütçe her okumada güncel (kuyruk durumu ve haftalık kullanım değişmiş olabilir).
  const current =
    last && !last.summary.stale
      ? { ...last, summary: { ...last.summary, budget: budgetRefresh(db) } }
      : last;
  // Kullanıcının kapattığı/ertelediği konular ve karara bağlanan onay kartları karttan düşer.
  const card = current ? { ...current, summary: summaryFilter(db, current.summary) } : current;
  // Girdi değişmediği için yeni özet üretilmeyen son gün (o gün "değişiklik yok" gösterilir).
  const noChange = summaryTrace(db)?.noChange ?? null;
  return NextResponse.json(
    { card, enabled: p.dailySummary, time: p.dailySummaryTime, noChange },
    { headers: NO_STORE },
  );
}

const startSchema = z.object({
  id: z.string().min(1).max(200),
  suggestion: z.string().min(1).max(40),
});

export async function POST(request: Request) {
  const parsed = startSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const r = suggestionStart(getDb(), parsed.data.id, parsed.data.suggestion);
  return NextResponse.json(
    r.ok
      ? { ok: true, card: r.oge, queueNo: r.kuyrukNo }
      : { ok: false, error: r.hata, card: r.oge ?? null },
    { status: r.ok ? 200 : r.oge ? 409 : 404, headers: NO_STORE },
  );
}
