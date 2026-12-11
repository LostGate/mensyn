// Gündem'deki biten işin sonuç kartı: GET ?no=N → iş defterindeki teslimden derlenen kart
// (lib/task-result.ts). Kart satır seçilince istenir; canlı akışa eklenmez (yük ve dosya taraması).
import { NextResponse } from "next/server";
import { join } from "node:path";
import { ledgerTasks } from "@/lib/task-progress-data";
import { teamFolder } from "@/lib/team-shutdown";
import { taskResultCard } from "@/lib/task-result";
import { workspaceRoot } from "@/lib/settings-server";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "cache-control": "no-store" };

export function GET(request: Request) {
  const no = Number(new URL(request.url).searchParams.get("no"));
  if (!Number.isInteger(no) || no <= 0) {
    return NextResponse.json(
      { error: apiError.invalidRequest },
      { status: 400, headers: NO_STORE },
    );
  }
  const folder = teamFolder();
  const task = folder ? ledgerTasks(folder).find((i) => i.no === no) : undefined;
  if (!task)
    return NextResponse.json({ error: apiError.noTask }, { status: 404, headers: NO_STORE });
  const root = workspaceRoot() || join(process.env.DB_PATH ?? "", "..", "..");
  return NextResponse.json({ card: taskResultCard(task, root) }, { headers: NO_STORE });
}
