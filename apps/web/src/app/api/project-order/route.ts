// Kenar çubuğundaki proje sırası (sürükle-bırak). Gövde: açık projelerin slug'ları, yeni sırasıyla.
// Bilinmeyen slug'lar atılır; listede olmayan açık projeler kayıtta sona eklenir.
import { asc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { projects, projectOrderWrite, sortByProjectOrder } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = z.object({ slugs: z.array(z.string().min(1).max(100)).max(500) });

export async function PUT(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: apiError.invalidOrder }, { status: 400 });
  }
  const db = getDb();
  const all = db
    .select({ slug: projects.slug })
    .from(projects)
    .orderBy(asc(projects.priority), asc(projects.name))
    .all();
  const known = new Set(all.map((p) => p.slug));
  const requested = parsed.data.slugs.filter((s) => known.has(s));
  const order = projectOrderWrite(
    db,
    sortByProjectOrder(all, requested).map((p) => p.slug),
  );
  return NextResponse.json({ slugs: order });
}
