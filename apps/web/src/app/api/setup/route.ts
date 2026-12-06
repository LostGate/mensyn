// Kurulum ayarı, düzenlenebilir alanlar (Ayarlar sayfası ve karşılama ekranı): ad, hitap, dil,
// ekip adları, kullanım amaçları, karşılama bitti mi. Biçim `SetupView` (@workspace/shared);
// eski görünüm `/api/setup-view` aynen kalır. PUT yalnız gönderilen alanları değiştirir.
import { NextResponse } from "next/server";
import { applySetupPatch, setupPatchSchema, setupView } from "@workspace/shared";
import { kurulumDosyasi, setupWrite, setupLoad } from "@workspace/shared/kurulum-yukle";
import { saveLanguage, savedLanguage } from "@/lib/language-server";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "cache-control": "no-store" };

export function GET() {
  return NextResponse.json(setupView(setupLoad(), savedLanguage()), { headers: noStore });
}

export async function PUT(request: Request) {
  const parsed = setupPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: apiError.invalidSetting,
        issues: parsed.error.issues.map((i) => i.path.join(".") || i.message),
      },
      { status: 400 },
    );
  }
  if (!kurulumDosyasi()) {
    return NextResponse.json({ error: apiError.setupWriteFailed }, { status: 500 });
  }
  const result = applySetupPatch(setupLoad(), parsed.data);
  if (!result.ok)
    return NextResponse.json(
      { error: apiError.invalidSetting, issues: [result.error] },
      { status: 400 },
    );

  const setup = setupWrite(result.kurulum);
  if (parsed.data.language) saveLanguage(parsed.data.language);
  return NextResponse.json(setupView(setup, savedLanguage()), { headers: noStore });
}
