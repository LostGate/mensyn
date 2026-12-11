// Kuyruk görevi: sırasını değiştir ({ position }) ya da iptal et ({ cancel: true }).
import { NextResponse } from "next/server";
import { z } from "zod";
import { cancelQueueItem, findQueueItem, moveQueueItem } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.union([
  z.object({ position: z.number().finite() }),
  z.object({ cancel: z.literal(true) }),
]);

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  }
  const { id } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const db = getDb();
  const item = findQueueItem(db, id);
  if (!item || item.id !== id) {
    return NextResponse.json({ error: apiError.noTask }, { status: 404 });
  }
  if ("cancel" in parsed.data) {
    return cancelQueueItem(db, id)
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: apiError.cannotCancelStarted }, { status: 409 });
  }
  if (item.status !== "bekliyor") {
    return NextResponse.json({ error: apiError.onlyPendingMovable }, { status: 409 });
  }
  moveQueueItem(db, id, parsed.data.position);
  return NextResponse.json({ ok: true });
}
