// Teslim arşivi listesi: 14 günü dolup arşive taşınan dosyalar (özgün proje ve yoluyla).
import { NextResponse } from "next/server";
import { archiveList } from "@workspace/shared/teslim-arsivi";
import { currentData } from "@/lib/deliveries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  const files = archiveList(currentData()).map((g) => ({
    project: g.project,
    projectName: g.projectName,
    accentColor: g.accentColor,
    path: g.path,
    name: g.name,
    size: g.size,
    modifiedAt: g.modifiedAt,
    archivedAt: g.arsivlendi,
  }));
  return NextResponse.json({ files }, { headers: { "cache-control": "no-store" } });
}
