// Kullanıcı profili (owner-profile.md) tam metin: Ayarlar > Profil. GET `{ markdown }` + ETag;
// PUT `{ markdown }` doğrular, yedek alır, yerinde yazar. `If-Match` verilirse arada başka yerde
// değişmişse 409 döner (ekip retleri profile ekleyebilir).
import { NextResponse } from "next/server";
import { readProfile, writeProfile, type ProfileError } from "@workspace/shared/profile-file";
import { apiError } from "@/lib/strings-api";
import { profileLocation } from "@/lib/settings-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const etag = (version: string) => `"${version}"`;
const noStore = (version: string) => ({ "cache-control": "no-store", etag: etag(version) });

function errorText(e: ProfileError | "conflict"): string {
  switch (e) {
    case "too-short":
      return apiError.profileShort;
    case "too-large":
      return apiError.profileLarge;
    case "no-heading":
      return apiError.profileUntitled;
    case "control-chars":
      return apiError.profileCheck;
    case "conflict":
      return apiError.profileConflict;
    default:
      return apiError.profileInvalid;
  }
}

export function GET() {
  const place = profileLocation();
  if (!place) return NextResponse.json({ error: apiError.setupWriteFailed }, { status: 500 });
  const p = readProfile(place.path);
  return NextResponse.json({ markdown: p.markdown }, { headers: noStore(p.version) });
}

export async function PUT(request: Request) {
  const place = profileLocation();
  if (!place) return NextResponse.json({ error: apiError.setupWriteFailed }, { status: 500 });
  const body = (await request.json().catch(() => null)) as { markdown?: unknown } | null;
  const ifMatch = request.headers.get("if-match")?.replace(/^W\//, "").replace(/"/g, "") || null;
  const result = writeProfile(place.path, body?.markdown, { backupDir: place.backupDir, ifMatch });
  if (!result.ok) {
    return NextResponse.json(
      { error: errorText(result.error), code: result.error },
      { status: result.error === "conflict" ? 409 : 400 },
    );
  }
  return NextResponse.json({ markdown: result.markdown }, { headers: noStore(result.version) });
}
