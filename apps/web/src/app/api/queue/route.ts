// İş kuyruğu: durum (GET) ve yeni görev ekleme (POST). Dağıtımı koordinatör yapar; web yalnızca yazar.
import { NextResponse } from "next/server";
import { z } from "zod";
import { addQueueItem } from "@workspace/db";
import { getDb } from "@/lib/db";
import { getProjects, getQueueState } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const addSchema = z.object({
  text: z.string().trim().min(1).max(8000),
  projectId: z.string().trim().max(64).nullable().optional(),
});

export function GET() {
  return NextResponse.json(getQueueState(), { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  }
  const parsed = addSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.taskTextRequired }, { status: 400 });
  const projectId = parsed.data.projectId || null;
  if (projectId && !getProjects().some((p) => p.slug === projectId)) {
    return NextResponse.json({ error: apiError.noProject }, { status: 400 });
  }
  const item = addQueueItem(getDb(), { text: parsed.data.text, projectId });
  return NextResponse.json(item, { status: 201 });
}
