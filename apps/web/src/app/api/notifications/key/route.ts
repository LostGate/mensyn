// Web Push için genel (public) VAPID anahtarı. Özel anahtar veri klasöründe kalır, buradan verilmez.
import { existsSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { NextResponse } from "next/server";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";

export function GET() {
  const path = dataPlaceResolve(dirname(process.env.DB_PATH ?? ""), "push-anahtar.json");
  if (!existsSync(path)) {
    return NextResponse.json({ error: apiError.noNotificationKey }, { status: 503 });
  }
  const { publicKey } = JSON.parse(readFileSync(path, "utf8")) as { publicKey: string };
  return NextResponse.json({ publicKey });
}
