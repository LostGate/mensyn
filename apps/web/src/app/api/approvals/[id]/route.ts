// Onay kararı (plan / teslim / sınır). Web yalnızca kararı yazar; durum geçişini koordinatör yapar.
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { approvals, taskEvents } from "@workspace/db";
import { getDb } from "@/lib/db";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

const decisionSchema = z.object({
  decision: z.enum(["onaylandi", "revize", "reddedildi"]),
  note: z.string().trim().max(4000).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const parsed = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: apiError.invalidDecision }, { status: 400 });
  }
  if (parsed.data.decision === "revize" && !parsed.data.note) {
    return NextResponse.json({ error: apiError.reviseNoteRequired }, { status: 400 });
  }
  const db = getDb();
  const approval = db.select().from(approvals).where(eq(approvals.id, id)).get();
  if (!approval) return NextResponse.json({ error: apiError.noApproval }, { status: 404 });
  if (approval.kind === "sinir" && parsed.data.decision === "revize") {
    return NextResponse.json({ error: apiError.noReviseOnLimitApproval }, { status: 400 });
  }
  if (approval.status !== "bekliyor") {
    return NextResponse.json({ error: apiError.decisionAlreadyMade }, { status: 409 });
  }
  db.update(approvals)
    .set({
      status: parsed.data.decision,
      decisionNote: parsed.data.note ?? null,
      decidedAt: new Date().toISOString(),
    })
    .where(eq(approvals.id, id))
    .run();
  db.insert(taskEvents)
    .values({
      taskId: approval.taskId,
      kind: "not",
      role: "director",
      message: `Decision: ${parsed.data.decision}${parsed.data.note ? ` — ${parsed.data.note}` : ""}`,
      data: { approvalId: id, kind: approval.kind },
    })
    .run();
  return NextResponse.json({ ok: true });
}
