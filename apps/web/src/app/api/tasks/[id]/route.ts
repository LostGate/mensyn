import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { approvals, questions, taskEvents, tasks } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const db = getDb();
  const task = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!task) return NextResponse.json({ error: apiError.noTask }, { status: 404 });
  const events = db
    .select()
    .from(taskEvents)
    .where(eq(taskEvents.taskId, id))
    .orderBy(asc(taskEvents.id))
    .all();
  const qs = db
    .select()
    .from(questions)
    .where(eq(questions.taskId, id))
    .orderBy(asc(questions.createdAt))
    .all();
  const aps = db
    .select()
    .from(approvals)
    .where(eq(approvals.taskId, id))
    .orderBy(asc(approvals.createdAt))
    .all();
  return NextResponse.json({ task, events, questions: qs, approvals: aps });
}
