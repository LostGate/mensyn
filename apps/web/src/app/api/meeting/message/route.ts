// Toplantı sayfasından koordinatöre mesaj: tek oturuma (genel ya da proje) ya da hepsine birden.
// "Hepsi": lib/toplanti-veri.ts hepsininOturumlari; her oturuma iş verdiği çalışanlar notu eklenir
// (lib/toplanti-duyuru.ts: aynı duyuruyu bir çalışana iki koordinatör iletmesin).
import { NextResponse } from "next/server";
import { z } from "zod";
import { meetingProjects } from "@workspace/db";
import { getDb } from "@/lib/db";
import { originAllowed } from "@/lib/sharing";
import { forwardToChat } from "@/lib/meeting-answer";
import { announcementNote, readTaskOwners } from "@/lib/meeting-announcement";
import { allSessions } from "@/lib/meeting-data";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  /** "genel", proje slug'ı ya da "hepsi". */
  target: z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/),
  text: z.string().trim().min(1).max(20_000),
});

export async function POST(request: Request) {
  if (!originAllowed(request.headers.get("origin"), request.headers.get("host")))
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  const { target, text } = parsed.data;
  const port = Number(process.env.WEB_PORT ?? 4100);
  let sessions: (string | null)[];
  if (target === "hepsi") sessions = allSessions();
  else if (target === "genel") sessions = [null];
  else if (meetingProjects(getDb()).some((p) => p.slug === target)) sessions = [target];
  else return NextResponse.json({ error: apiError.noProject }, { status: 404 });
  const owners = target === "hepsi" ? readTaskOwners() : {};
  const body = (p: string | null) =>
    target === "hepsi"
      ? `[Meeting, to all coordinators] ${text}\n\n${announcementNote(p, owners)}`
      : text;
  const result = await Promise.allSettled(
    sessions.map((p) => forwardToChat(p, { t: "gonder", text: body(p) }, port)),
  );
  const outgoing = result.filter((s) => s.status === "fulfilled").length;
  if (!outgoing)
    return NextResponse.json({ error: apiError.coordinatorUnreachable }, { status: 502 });
  return NextResponse.json({ ok: true, sent: outgoing, total: sessions.length });
}
