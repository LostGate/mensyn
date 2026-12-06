// Arayüz dili (profil menüsü → Dil): okur ve kaydeder. Kaydedince sunucu o dile geçer; istemci
// sayfayı yeniden yükler, Electron başlık çubuğu ve bildirimleri köprüden öğrenir.
import { NextResponse } from "next/server";
import { z } from "zod";
import { LANGUAGES } from "@/lib/language";
import { saveLanguage, loadServerLanguage } from "@/lib/language-server";
import { texts } from "@/lib/strings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const body = z.object({ dil: z.enum(LANGUAGES as [string, ...string[]]) });

export function GET() {
  return NextResponse.json(
    { dil: loadServerLanguage() },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function PUT(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: texts.languageSelection.invalid }, { status: 400 });
  }
  const language = parsed.data.dil === "tr" ? "tr" : "en";
  saveLanguage(language);
  return NextResponse.json({ dil: language });
}
