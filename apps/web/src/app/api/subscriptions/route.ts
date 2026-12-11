// Abonelik ekleme/güncelleme (Kullanım sayfasındaki form). Silme yok: biten abonelik pasif yapılır.
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { subscriptions } from "@workspace/db";
import { subscriptionInputSchema } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = subscriptionInputSchema.extend({
  id: z.string().optional(),
  active: z.boolean().default(true),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: apiError.infoMissing }, { status: 400 });
  }
  const { id, name, fee, currency, period, renewalDate, notes, active } = parsed.data;
  const values = { name, monthlyFee: fee, currency, period, renewalDate, notes, active };
  const db = getDb();
  if (id) {
    const r = db.update(subscriptions).set(values).where(eq(subscriptions.id, id)).run();
    if (r.changes === 0)
      return NextResponse.json({ error: apiError.noSubscription }, { status: 404 });
  } else {
    db.insert(subscriptions).values(values).run();
  }
  return NextResponse.json({ ok: true });
}
