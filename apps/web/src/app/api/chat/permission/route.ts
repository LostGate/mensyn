// Koordinatörün izin kartı: Direktör'ün "İzin ver / Reddet" kararı. Yalnızca bekleyen kart
// değiştirilebilir; koordinatör kararı ~1 sn içinde görür ve adımı yapar ya da atlar.
import { NextResponse } from "next/server";
import { z } from "zod";
import { readSetting, writeSetting } from "@workspace/db";
import { CHAT_PERMISSION_KEY_PREFIX } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = z.object({
  id: z.string().uuid(),
  decision: z.enum(["izin", "ret"]),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const key = CHAT_PERMISSION_KEY_PREFIX + parsed.data.id;
  const db = getDb();
  if (readSetting(db, key) !== "bekliyor") {
    return NextResponse.json({ error: apiError.permissionNotWaiting }, { status: 409 });
  }
  writeSetting(db, key, parsed.data.decision);
  return NextResponse.json({ ok: true });
}
