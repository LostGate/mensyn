// Hata bildirimi taslakları (kullanıcı kurulumu): GET liste + içerik; POST { file } kullanıcının onayıyla
// ana depoya gönderir (scripts/bug-report.mjs send --yes). Düğme basılması onaydır.
import { NextResponse } from "next/server";
import { z } from "zod";
import { runScript, type BugReport } from "@/lib/mensyn-scripts";

export const dynamic = "force-dynamic";

export async function GET() {
  const list = await runScript<Omit<BugReport, "body">[]>("bug-report", ["list"]);
  if (!list.ok || !list.data) return NextResponse.json({ reports: [], error: list.error });
  const reports: BugReport[] = [];
  for (const r of list.data.slice(0, 20)) {
    const full = await runScript<BugReport>("bug-report", ["show", "--file", r.file]);
    reports.push(full.data ?? r);
  }
  return NextResponse.json({ reports, error: null });
}

const schema = z.object({ file: z.string().regex(/^[\w.-]+\.md$/) });

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ ok: false, error: "invalid report" }, { status: 400 });
  const r = await runScript<{ result: string; url: string | null }>("bug-report", [
    "send",
    "--file",
    parsed.data.file,
    "--yes",
  ]);
  return NextResponse.json(
    { ok: r.ok, result: r.data, error: r.error },
    { status: r.ok ? 200 : 502 },
  );
}
