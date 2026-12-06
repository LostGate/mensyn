// Kurulum ayarının arayüz görünümü (`useKurulum()` besler): ad, unvan, ekip adları, kısayollar.
// Kaynak `<veri>\kurulum.json`; yoksa varsayılanlarla oluşturulur.
import { NextResponse } from "next/server";
import { clientSetupView } from "@workspace/shared";
import { setupLoad } from "@workspace/shared/kurulum-yukle";
import { loadServerLanguage } from "@/lib/language-server";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(clientSetupView(setupLoad(), loadServerLanguage()), {
    headers: { "Cache-Control": "no-store" },
  });
}
