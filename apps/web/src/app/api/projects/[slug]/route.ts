// Projenin görünen adını değiştirir (kenar çubuğunda "Yeniden adlandır"; `proje ad` ile aynı iş).
// Slug, oturum ve klasör aynı kalır.
import { NextResponse } from "next/server";
import { z } from "zod";
import { projectNameChange } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = z.object({ name: z.string().trim().min(1).max(60) });

export async function PATCH(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: apiError.nameEmpty }, { status: 400 });
  }
  if (!projectNameChange(getDb(), slug, parsed.data.name)) {
    return NextResponse.json({ error: apiError.noProjectDot }, { status: 404 });
  }
  return NextResponse.json({ slug, name: parsed.data.name });
}
