// Güncellemeler > "Uygulayalım mı?": öneri genel koordinatörün sohbetine iş isteği olarak gider (mevcut
// sohbet ws'si, Toplantı mesajlarıyla aynı yol) ve "İstendi" olarak kalıcı işaretlenir. Aynı öneri iki
// kez gönderilmez. Düğme işi kendisi yapmaz; işi koordinatör yürütür.
import { NextResponse } from "next/server";
import { z } from "zod";
import { updateRequestText } from "@workspace/shared";
import { readUpdates, saveRequest, readRequests } from "@/lib/updates";
import { originAllowed } from "@/lib/sharing";
import { forwardToChat } from "@/lib/meeting-answer";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ id: z.string().min(1).max(200) });

/** Aynı anda iki tıklama (iki sekme) aynı öneriyi iki kez göndermesin. */
const inProgress = new Set<string>();

export async function POST(request: Request) {
  if (!originAllowed(request.headers.get("origin"), request.headers.get("host")))
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const { id } = parsed.data;

  const previous = readRequests()[id];
  if (previous)
    return NextResponse.json({ ok: true, requestedAt: previous, alreadyRequested: true });
  const record = readUpdates().kayitlar.find((k) => k.id === id);
  if (!record) return NextResponse.json({ error: apiError.noRecord }, { status: 404 });
  if (!record.oneri) return NextResponse.json({ error: apiError.noSuggestion }, { status: 400 });
  if (inProgress.has(id)) return NextResponse.json({ error: apiError.sending }, { status: 409 });

  inProgress.add(id);
  try {
    await forwardToChat(
      null,
      { t: "gonder", text: updateRequestText(record) },
      Number(process.env.WEB_PORT ?? 4100),
    );
    const an = new Date().toISOString();
    saveRequest(id, an);
    return NextResponse.json({ ok: true, requestedAt: an });
  } catch {
    return NextResponse.json({ error: apiError.coordinatorUnreachable }, { status: 502 });
  } finally {
    inProgress.delete(id);
  }
}
