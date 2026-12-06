// Web Push aboneliği: cihazın tarayıcısının verdiği uç nokta ve anahtarlar kaydedilir / silinir.
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { pushSubscriptions } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
  label: z.string().max(80).optional(),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidSubscription }, { status: 400 });
  const { endpoint, keys, label } = parsed.data;
  getDb()
    .insert(pushSubscriptions)
    .values({ endpoint, p256dh: keys.p256dh, auth: keys.auth, label: label ?? "" })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { p256dh: keys.p256dh, auth: keys.auth, lastError: null },
    })
    .run();
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const body = (await request.json().catch(() => null)) as { endpoint?: string } | null;
  if (!body?.endpoint) return NextResponse.json({ error: apiError.noEllipsis }, { status: 400 });
  getDb().delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, body.endpoint)).run();
  return NextResponse.json({ ok: true });
}
