// Sağlık kontrolü (PLAN bölüm 10 için altyapı). Veritabanı açılıyor mu, koordinatör yaşıyor mu?
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { projects, settings } from "@workspace/db";
import { getDb } from "@/lib/db";
import { versionInfo } from "@/lib/version";

export const dynamic = "force-dynamic";

const HEARTBEAT_STALE_MS = 15_000;

export function GET() {
  try {
    const db = getDb();
    const projectCount = db.select().from(projects).all().length;
    const heartbeat = db
      .select()
      .from(settings)
      .where(eq(settings.key, "coordinator_heartbeat"))
      .get();
    const heartbeatAt = heartbeat ? new Date(heartbeat.value) : null;
    const coordinatorAlive =
      heartbeatAt !== null && Date.now() - heartbeatAt.getTime() < HEARTBEAT_STALE_MS;
    return NextResponse.json({
      ok: true,
      db: true,
      projects: projectCount,
      coordinator: { alive: coordinatorAlive, heartbeatAt: heartbeatAt?.toISOString() ?? null },
      ...versionInfo(),
      mode: process.env.NODE_ENV === "production" ? "kararli" : "gelistirme",
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, db: false, error: error instanceof Error ? error.message : String(error) },
      { status: 503 },
    );
  }
}
