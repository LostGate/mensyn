// Sohbet: Direktör mesajı yazar (koordinatör ~1 sn içinde yanıtlamaya başlar); eski mesajlar sayfalanır.
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { existsSync } from "node:fs";
import { chatMessages, projects } from "@workspace/db";
import { resolveUpload, uploadsDir } from "@workspace/shared/uploads";
import { getChatMessages } from "@/lib/chat";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const attachment = z.object({
  name: z.string().min(1).max(200),
  path: z.string().min(1).max(300),
  size: z.number().int().min(0),
  mime: z.string().max(120),
});

const schema = z.object({
  text: z.string().trim().max(8000).default(""),
  projectId: z.string().optional(),
  attachments: z.array(attachment).max(10).default([]),
});

export function GET(request: Request) {
  const before = Number(new URL(request.url).searchParams.get("before")) || undefined;
  return NextResponse.json({ messages: getChatMessages(before) });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.text && parsed.data.attachments.length === 0)) {
    return NextResponse.json({ error: apiError.messageEmptyLong }, { status: 400 });
  }
  // Ekler yalnızca yükleme klasöründeki gerçek dosyalar olabilir.
  const root = uploadsDir(process.env.DB_PATH ?? "");
  const additions = parsed.data.attachments.filter((e) => {
    const full = resolveUpload(root, e.path);
    return full !== null && existsSync(full);
  });
  if (additions.length !== parsed.data.attachments.length) {
    return NextResponse.json({ error: apiError.noAttachmentReload }, { status: 400 });
  }
  const db = getDb();
  const projectId =
    parsed.data.projectId &&
    db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, parsed.data.projectId))
      .get()
      ? parsed.data.projectId
      : null;
  const row = db
    .insert(chatMessages)
    .values({
      role: "direktor",
      status: "bekliyor",
      content: parsed.data.text,
      projectId,
      actions: additions.map((e) => ({ kind: "ek" as const, ...e })),
    })
    .returning({ id: chatMessages.id })
    .get();
  return NextResponse.json({ id: row.id }, { status: 201 });
}
