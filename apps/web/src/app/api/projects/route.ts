// Yeni proje ([+] penceresi). Yalnız ad yeterli: klasör Workspace\projects\<ad> altında oluşturulur.
// "Var olan klasörü seç" ile gelen klasör git deposu değilse sistem hazırlar (hazirla.ts).
import { existsSync } from "node:fs";
import { placeResolve } from "@workspace/shared/yerlesim";
import { isAbsolute, join, resolve } from "node:path";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { projects } from "@workspace/db";
import { getDb } from "@/lib/db";
import { prepareFolder, protectedFolder, slugOf } from "./prepare";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = z.object({
  name: z.string().trim().min(2).max(60),
  repoPath: z.string().trim().max(400).optional(),
  accentColor: z.enum(["blue", "amber", "green", "purple", "pink", "teal"]).default("blue"),
});

const workspaceRoot = () =>
  process.env.WORKSPACE_ROOT || join(process.env.DB_PATH ?? "", "..", "..");

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: apiError.projectNameShort }, { status: 400 });
  }
  const { name, accentColor } = parsed.data;
  const slug = slugOf(name);
  const selected = parsed.data.repoPath ? resolve(parsed.data.repoPath) : null;
  const repoPath = selected ?? placeResolve(workspaceRoot(), "projeler", slug);
  if (selected && (!isAbsolute(selected) || !existsSync(selected))) {
    return NextResponse.json({ error: apiError.noFolder }, { status: 400 });
  }
  if (protectedFolder(repoPath)) {
    return NextResponse.json(
      {
        error: apiError.folderForbidden,
      },
      { status: 400 },
    );
  }
  const db = getDb();
  if (db.select().from(projects).where(eq(projects.slug, slug)).get()) {
    return NextResponse.json({ error: apiError.projectExists }, { status: 409 });
  }
  try {
    await prepareFolder(repoPath);
  } catch {
    return NextResponse.json({ error: apiError.folderPrepareFailed }, { status: 500 });
  }
  const maxPriority = Math.max(
    0,
    ...db
      .select()
      .from(projects)
      .all()
      .map((p) => p.priority),
  );
  db.insert(projects)
    .values({ slug, name, category: "aktif", priority: maxPriority + 1, repoPath, accentColor })
    .run();
  return NextResponse.json({ slug }, { status: 201 });
}
