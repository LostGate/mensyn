// Ayarlar > Uzak bağlantı: bu bilgisayarın tailnet adresi ve uzaktan bağlanabilen hesaplar (salt okuma).
// Tailscale yoksa `available: false`. Erişim kapısı proxy.ts'te; burası yalnız bilgi verir.
import { NextResponse } from "next/server";
import { permittedAccounts, tailnetInfo } from "@/lib/tailnet";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface RemoteInfo {
  available: boolean;
  /** `https://<makine>.<tailnet>.ts.net` ya da null. */
  address: string | null;
  /** İzinli hesaplar; ayarda yoksa bu bilgisayarın sahibi. */
  allowed: string[];
  /** `allowed` ayardan mı geldi (false: yalnız sahip). */
  configured: boolean;
}

export function GET() {
  const bilgi = tailnetInfo();
  const ayarli = permittedAccounts();
  const info: RemoteInfo = {
    available: !!bilgi,
    address: bilgi ? `https://${bilgi.host}` : null,
    allowed: ayarli.length ? ayarli : bilgi?.sahip ? [bilgi.sahip] : [],
    configured: ayarli.length > 0,
  };
  return NextResponse.json(info, { headers: { "cache-control": "no-store" } });
}
