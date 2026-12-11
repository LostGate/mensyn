// Çalışma kapısı (coordinator/src/work-gate.ts): arayüz görünürken bu uca damga gönderir;
// koordinatör açılışından sonraki ilk damga ekibin işe başlamasına izin verir. Yalnız arayüz
// (work-gate.tsx) çağırır; sağlık kontrolü ve arka plan istekleri kapıyı açmaz.
import { dataPlaceResolve, stateFile } from "@workspace/shared/yerlesim";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const GATE_REQUEST = "kapi-istek.json";

export async function POST(request: Request) {
  const db = process.env.DB_PATH;
  if (!db) return NextResponse.json({ ok: false }, { status: 500 });
  let source = "arayuz";
  try {
    const body = (await request.json()) as { source?: unknown };
    if (typeof body.source === "string" && /^[a-z-]{1,20}$/.test(body.source)) source = body.source;
  } catch {
    // gövdesiz istek
  }
  const dir = dataPlaceResolve(dirname(db), "ekip");
  mkdirSync(dir, { recursive: true });
  const path = stateFile(dir, GATE_REQUEST);
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(
    temporary,
    JSON.stringify({ time: Date.now(), source, zaman: Date.now(), kaynak: source }),
  );
  renameSync(temporary, path);
  return NextResponse.json({ ok: true });
}
