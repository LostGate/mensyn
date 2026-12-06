// Süren sohbet yanıtını durdurur: satır "durduruldu" olur, koordinatör çağrıyı ~1 sn içinde keser.
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { chatMessages } from "@workspace/db";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export function POST() {
  const result = getDb()
    .update(chatMessages)
    .set({ status: "durduruldu", updatedAt: new Date().toISOString() })
    .where(and(eq(chatMessages.role, "koordinator"), eq(chatMessages.status, "yaziyor")))
    .run();
  return NextResponse.json({ stopped: result.changes });
}
