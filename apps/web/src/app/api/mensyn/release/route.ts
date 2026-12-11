// "Sürüm çıkar" (yalnız ana depo kurulumu): GET son sürüm + öneriler; POST { version } tek adımda sürüm
// hazırlar (scripts/release.mjs cut --yes: dışa aktarım + iz taraması + yayın deposu commit'i + imzalı
// etiket). GitHub'a gönderme yok (Level 2); gönderme komutları yanıtta.
import { NextResponse } from "next/server";
import { z } from "zod";
import { runScript, type ReleaseResult, type ReleaseStatus } from "@/lib/mensyn-scripts";

export const dynamic = "force-dynamic";
/** Dışa aktarım + tarama (~1600 dosya) bir iki dakika sürebilir. */
const CUT_TIMEOUT_MS = 10 * 60_000;

export async function GET() {
  const r = await runScript<ReleaseStatus>("release", ["status"]);
  return NextResponse.json({ status: r.data, error: r.error });
}

const schema = z.object({ version: z.string().regex(/^v\d+\.\d+\.\d+(-beta\.\d+)?$/) });

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ ok: false, error: "invalid version" }, { status: 400 });
  const r = await runScript<ReleaseResult>(
    "release",
    ["cut", "--version", parsed.data.version, "--yes"],
    CUT_TIMEOUT_MS,
  );
  return NextResponse.json(
    { ok: r.ok, result: r.data, error: r.error },
    { status: r.ok ? 200 : 502 },
  );
}
