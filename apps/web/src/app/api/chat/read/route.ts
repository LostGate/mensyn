// Proje sohbeti okundu (kenar çubuğundaki okunmamış göstergesi kalkar). Gövde: { proje: slug | null,
// ogeId?: görünen son öğe }. Okuma geri gitmez; değişiklik /api/live "okunmamis" olayıyla yayılır.
import { NextResponse } from "next/server";
import { z } from "zod";
import { chatRead } from "@workspace/db";
import { validProjectSlug } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = z.object({
  project: z.string().nullable(),
  itemId: z.string().min(1).max(200).optional(),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  const project = parsed.success ? parsed.data.project : undefined;
  if (project === undefined || (project !== null && !validProjectSlug(project))) {
    return NextResponse.json({ error: apiError.invalidProject }, { status: 400 });
  }
  const seq = chatRead(getDb(), project, parsed.data!.itemId);
  return NextResponse.json({ seq });
}
