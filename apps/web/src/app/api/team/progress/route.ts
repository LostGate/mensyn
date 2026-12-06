// İş gidişatı: süren her işin aşaması, süresi, kalan süre tahmini ve "şimdi kapatırsam ne olur";
// yanında son kapanış hazırlığının hâli (ana ekrandaki "Kapatacağım" paneli 3 sn'de bir okur).
import { join } from "node:path";
import { NextResponse } from "next/server";
import { getTeamActivity, meetingProjects } from "@workspace/db";
import { panelData } from "@workspace/nazik/panel.mjs";
import { getDb } from "@/lib/db";
import { teamFolder, shutdownProgress } from "@/lib/team-shutdown";
import { collectProgress } from "@/lib/task-progress-data";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TITLE = { "cache-control": "no-store" };

export function GET() {
  const folder = teamFolder();
  if (!folder)
    return NextResponse.json({ error: apiError.noDbPath }, { status: 503, headers: TITLE });
  const progress = collectProgress({
    klasor: folder,
    workspaceRoot: process.env.WORKSPACE_ROOT || join(folder, "..", ".."),
    etkinlik: getTeamActivity(getDb()),
    panel: panelData(),
  });
  // Sohbetteki iş listeleri işleri proje adı ve rengiyle gruplar (lib/is-listeleri.ts).
  const projects = meetingProjects(getDb());
  return NextResponse.json(
    { gidisat: progress, kapanis: shutdownProgress(folder), projeler: projects },
    { headers: TITLE },
  );
}
