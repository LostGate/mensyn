// Geliştirici kurulumu: GET dallar/fork/geride mi; POST { action: "propose", branch, title } fork'a gönderip
// PR açar, { action: "sync" } ana depodan çekip yerel main'e birleştirir (başarılıysa canlı güncelleme
// istenir; çakışırsa koordinatöre "ekip çözsün" mesajı gider). Düğme basılması kullanıcının onayıdır.
import { NextResponse } from "next/server";
import { z } from "zod";
import { chatMessages, readSetting, writeSetting } from "@workspace/db";
import { LIVE_UPDATE_REQUEST_KEY, UI_LANGUAGE_KEY } from "@workspace/shared";
import { getDb } from "@/lib/db";
import { runScript, type ContribStatus } from "@/lib/mensyn-scripts";
import { installTextByLanguage } from "@/lib/strings-install";

export const dynamic = "force-dynamic";

export async function GET() {
  const r = await runScript<ContribStatus>("contrib", ["status"]);
  return NextResponse.json({ status: r.data, error: r.error });
}

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("propose"),
    branch: z.string().min(1).max(200),
    title: z.string().trim().min(3).max(200),
  }),
  z.object({ action: z.literal("sync") }),
]);

/** Çakışmayı ekibe bırakır: koordinatörün genel sohbetine kullanıcı adına iş yazılır. */
function conflictTask(files: string[], commits: number): void {
  const db = getDb();
  const tr = readSetting(db, UI_LANGUAGE_KEY) === "tr";
  const list = files.slice(0, 20).join(", ");
  const content = installTextByLanguage[tr ? "tr" : "en"].syncConflictTask(commits, list);
  db.insert(chatMessages)
    .values({ role: "direktor", status: "bekliyor", content, projectId: null, actions: [] })
    .run();
}

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ ok: false, error: "invalid request" }, { status: 400 });
  if (parsed.data.action === "propose") {
    const { branch, title } = parsed.data;
    const r = await runScript<{ url: string; branch: string }>("contrib", [
      "propose",
      "--branch",
      branch,
      "--title",
      title,
      "--yes",
    ]);
    return NextResponse.json(
      { ok: r.ok, result: r.data, error: r.error },
      { status: r.ok ? 200 : 502 },
    );
  }
  const r = await runScript<{ result: string; commits?: number; files?: string[] }>("contrib", [
    "sync",
    "--yes",
  ]);
  if (r.ok && r.data?.result === "merged")
    writeSetting(getDb(), LIVE_UPDATE_REQUEST_KEY, new Date().toISOString());
  if (r.ok && r.data?.result === "conflict") conflictTask(r.data.files ?? [], r.data.commits ?? 0);
  return NextResponse.json(
    { ok: r.ok, result: r.data, error: r.error },
    { status: r.ok ? 200 : 502 },
  );
}
