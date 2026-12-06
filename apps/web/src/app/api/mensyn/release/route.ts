// "Sürüm çıkar" (yalnız ana depo kurulumu): GET son sürüm + öneriler; POST { version } imzalı etiket atar
// (scripts/release.mjs cut --yes). GitHub'a gönderme yok (Level 2).
import { NextResponse } from "next/server";
import { z } from "zod";
import { runScript, type ReleaseStatus } from "@/lib/mensyn-scripts";

export const dynamic = "force-dynamic";

export async function GET() {
  const r = await runScript<ReleaseStatus>("release", ["status"]);
  return NextResponse.json({ status: r.data, error: r.error });
}

const schema = z.object({ version: z.string().regex(/^v\d+\.\d+\.\d+(-beta\.\d+)?$/) });

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ ok: false, error: "invalid version" }, { status: 400 });
  const r = await runScript<{ tag: string; principal: string }>("release", [
    "cut",
    "--version",
    parsed.data.version,
    "--yes",
  ]);
  return NextResponse.json(
    { ok: r.ok, result: r.data, error: r.error },
    { status: r.ok ? 200 : 502 },
  );
}
