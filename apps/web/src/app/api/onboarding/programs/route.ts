// Karşılamadaki programlar adımı: GET ?ids=python,kicad → kurulu mu (sürümüyle);
// GET ?job=<id> → kurulum işinin durumu; POST { id } → kullanıcının tıklamasıyla winget kurulumu
// (WORKSPACE_INSTALL_DRY_RUN=1 iken gerçek kurulum yapılmaz).
import { NextResponse } from "next/server";
import { PROGRAM_IDS, isProgramId } from "@/lib/onboarding/programs";
import {
  detectPrograms,
  installJob,
  isDryRun,
  startInstall,
} from "@/lib/onboarding/programs-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "cache-control": "no-store" };

export async function GET(request: Request) {
  const url = new URL(request.url);
  const job = url.searchParams.get("job");
  if (job !== null) {
    if (!isProgramId(job)) return NextResponse.json({ error: "unknown program" }, { status: 400 });
    return NextResponse.json({ job: installJob(job) }, { headers: noStore });
  }
  const asked = (url.searchParams.get("ids") ?? PROGRAM_IDS.join(","))
    .split(",")
    .filter(isProgramId);
  const programs = await detectPrograms([...new Set(asked)]);
  return NextResponse.json({ programs, dryRun: isDryRun() }, { headers: noStore });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
  if (!isProgramId(body?.id))
    return NextResponse.json({ error: "unknown program" }, { status: 400 });
  return NextResponse.json({ job: startInstall(body.id) }, { headers: noStore });
}
