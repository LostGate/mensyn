// Direktör müdahalesi (M6): web yalnızca komut satırı yazar; koordinatör ~1 sn içinde uygular.
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { taskCommands, tasks } from "@workspace/db";
import { TASK_COMMAND_KINDS, TASK_SIZES } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const schema = z.object({
  kind: z.enum(TASK_COMMAND_KINDS),
  text: z.string().trim().max(4000).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: apiError.invalidCommand }, { status: 400 });
  }
  if ((parsed.data.kind === "yonlendir" || parsed.data.kind === "revize") && !parsed.data.text) {
    return NextResponse.json({ error: "Talimat metni gerekli" }, { status: 400 });
  }
  if (
    parsed.data.kind === "boyut" &&
    !(TASK_SIZES as readonly string[]).includes(parsed.data.text ?? "")
  ) {
    return NextResponse.json({ error: apiError.invalidSize }, { status: 400 });
  }
  const db = getDb();
  if (!db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, id)).get()) {
    return NextResponse.json({ error: apiError.noTask }, { status: 404 });
  }
  const pending = db
    .select({ id: taskCommands.id })
    .from(taskCommands)
    .where(and(eq(taskCommands.taskId, id), eq(taskCommands.status, "bekliyor")))
    .get();
  if (pending) {
    return NextResponse.json({ error: apiError.previousCommand }, { status: 409 });
  }
  const commandId = crypto.randomUUID();
  db.insert(taskCommands)
    .values({
      id: commandId,
      taskId: id,
      kind: parsed.data.kind,
      text: parsed.data.text ?? null,
    })
    .run();
  return NextResponse.json({ id: commandId }, { status: 202 });
}
