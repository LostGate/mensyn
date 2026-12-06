// Soru cevabı: Direktör cevaplar, koordinatör bir sonraki tikte görevi sürdürür.
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { questions, taskEvents } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const answerSchema = z.object({ answer: z.string().trim().min(1).max(4000) });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const parsed = answerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: apiError.invalidAnswer }, { status: 400 });
  }
  const db = getDb();
  const q = db.select().from(questions).where(eq(questions.id, id)).get();
  if (!q) return NextResponse.json({ error: apiError.noQuestion }, { status: 404 });
  if (q.status !== "bekliyor")
    return NextResponse.json({ error: apiError.questionAlreadyAnswered }, { status: 409 });

  db.update(questions)
    .set({ answer: parsed.data.answer, status: "cevaplandi", answeredAt: new Date().toISOString() })
    .where(eq(questions.id, id))
    .run();
  db.insert(taskEvents)
    .values({
      taskId: q.taskId,
      kind: "not",
      role: "director",
      message: apiError.soruCevaplandi(parsed.data.answer),
      data: { questionId: id },
    })
    .run();
  return NextResponse.json({ ok: true });
}
