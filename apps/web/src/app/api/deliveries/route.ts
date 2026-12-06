// Teslimler listesi: tüm projelerin `teslim\` klasörlerindeki dosyalar, en yeni üstte.
import { NextResponse } from "next/server";
import { listDeliveriesCached } from "@/lib/deliveries";
import { getDeliveryRoots } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  const roots = getDeliveryRoots();
  return NextResponse.json(
    {
      projects: roots.map((r) => ({ key: r.key, name: r.name, accentColor: r.accentColor })),
      files: listDeliveriesCached(roots),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
