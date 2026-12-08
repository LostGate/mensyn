// Çalışan penceresi: rolün dalı ve son commit'i (lib/worker-branch.ts). Pencere açıkken 10 sn'de bir.
import { join } from "node:path";
import { NextResponse } from "next/server";
import { teamFolder } from "@/lib/team-shutdown";
import { apiError } from "@/lib/strings-api";
import { workerBranch } from "@/lib/worker-branch";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const role = q.get("role") ?? "";
  const project = q.get("project");
  const folder = teamFolder();
  if (!/^[\w-]{1,64}$/.test(role) || (project && !/^[\w.-]{1,80}$/.test(project)) || !folder)
    return NextResponse.json({ error: apiError.invalidRole }, { status: 400 });
  const root = process.env.WORKSPACE_ROOT || join(folder, "..", "..");
  const dal = await workerBranch(root, role, project);
  return NextResponse.json({ dal }, { headers: { "cache-control": "no-store" } });
}
