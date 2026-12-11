// "Güncelle" düğmesi: GET koordinatörün yayınladığı sürüm durumunu (ve betiğin son kaydını) verir;
// POST isteği ayara yazar, koordinatör ~5 sn içinde alır (canli-guncelleme.ts).
import { NextResponse } from "next/server";
import { readSetting, writeSetting } from "@workspace/db";
import {
  CORE_RESTORE_REQUEST_KEY,
  CORE_ROLLBACK_REQUEST_KEY,
  LIVE_UPDATE_REQUEST_KEY,
  VERSION_STATUS_KEY,
  parseVersionSummary,
  type VersionSummary,
} from "@workspace/shared";
import { getDb } from "@/lib/db";
import { updateStatus } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** Koordinatör bu süredir yazmadıysa durum bayat sayılır (kapalı ya da yeniden başlıyor). */
const STALE_MS = 30_000;

export function GET() {
  const raw = readSetting(getDb(), VERSION_STATUS_KEY);
  let summary: VersionSummary | null = parseVersionSummary(raw);
  if (summary && Date.now() - Date.parse(summary.time) > STALE_MS) summary = null;
  return NextResponse.json({ summary, record: updateStatus() });
}

/**
 * Gövde yoksa ya da { action: "update" } ise güncelleme; { action: "rollback" } önceki sürüme dönüş;
 * { action: "restore" } değişmiş çekirdeği temiz sürüme geri getirir (kullanıcı kurulumu).
 */
export async function POST(req: Request) {
  let action = "update";
  try {
    const body = (await req.json()) as { action?: unknown };
    if (body?.action === "rollback" || body?.action === "restore") action = body.action;
  } catch {
    // gövdesiz istek: güncelleme (kenar çubuğu düğmesi)
  }
  const value = new Date().toISOString();
  const key =
    action === "rollback"
      ? CORE_ROLLBACK_REQUEST_KEY
      : action === "restore"
        ? CORE_RESTORE_REQUEST_KEY
        : LIVE_UPDATE_REQUEST_KEY;
  writeSetting(getDb(), key, value);
  return NextResponse.json({ ok: true, action });
}
