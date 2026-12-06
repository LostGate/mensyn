// Görev talebi: "Ne yapalım?" kutusu buraya yazar (PLAN 9.1: web DB'ye yazar, koordinatör işler).
import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { projects, taskEvents, tasks } from "@workspace/db";
import { createTaskRequestSchema } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

export function GET() {
  const db = getDb();
  const rows = db.select().from(tasks).orderBy(desc(tasks.createdAt)).limit(100).all();
  return NextResponse.json({ tasks: rows });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createTaskRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: apiError.invalidDemand, issues: parsed.error.issues },
      { status: 400 },
    );
  }
  const db = getDb();

  // Proje verilmemişse: tek aktif proje varsa ona bağla; yoksa öncelikli aktif projeye bağla,
  // Koordinatör netleştirmede projeyi doğrular veya sorar.
  let projectId = parsed.data.projectId;
  if (!projectId) {
    const active = db.select().from(projects).where(eq(projects.category, "aktif")).all();
    const chosen = active.sort((a, b) => a.priority - b.priority)[0];
    if (!chosen) {
      return NextResponse.json({ error: apiError.noActiveProject }, { status: 409 });
    }
    projectId = chosen.id;
  } else if (!db.select().from(projects).where(eq(projects.id, projectId)).get()) {
    return NextResponse.json({ error: apiError.noProject }, { status: 404 });
  }

  const id = crypto.randomUUID();
  db.insert(tasks).values({ id, projectId, requestText: parsed.data.text, status: "talep" }).run();
  db.insert(taskEvents)
    .values({
      taskId: id,
      kind: "durum",
      role: "director",
      message: apiError.requestReceived,
      data: { to: "talep" },
    })
    .run();
  return NextResponse.json({ id }, { status: 201 });
}
