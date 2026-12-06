// "Arkada ne var" paneli: GET nazik ağır iş sırası (çalışan, sıradaki, slotu bırakan; sahip, proje,
// süre, geçmişten tahmin) + odak durumu. POST { durdur: pid }: yalnız sıradaki bir nazik işini tüm
// ağacıyla kapatır (arayüz önce onay ister); sırada olmayan PID reddedilir.
import { NextResponse } from "next/server";
import { stop } from "@workspace/nazik/stop.mjs";
import { panelData } from "@workspace/nazik/panel.mjs";
import { roleLabel } from "@workspace/shared";
import { workerCommandCount } from "@/lib/background-server";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TITLE = { "cache-control": "no-store" };

/** Rol kimliğine görünen ad ekler ("calisan2" → "çalışan"). */
function rename<T extends { rol?: string; sahip?: string }>(g: T): T & { sahipAdi?: string } {
  if (g.sahip === "kullanici") return { ...g, sahipAdi: "Sen" };
  return g.rol ? { ...g, sahipAdi: roleLabel(g.rol) } : g;
}

export function GET() {
  const v = panelData();
  return NextResponse.json(
    {
      ...v,
      calisan: v.calisan.map(rename),
      sirada: v.sirada.map(rename),
      birakilan: v.birakilan.map(rename),
      // Çalışanların arka plan komutları (hap "Arkada n iş" sayısına girer).
      komut: workerCommandCount(v),
    },
    { headers: TITLE },
  );
}

export async function POST(request: Request) {
  let pid: number;
  try {
    pid = Number((await request.json())?.durdur);
  } catch {
    return NextResponse.json({ error: apiError.invalidJson }, { status: 400, headers: TITLE });
  }
  const v = panelData();
  const known = [...v.calisan, ...v.sirada, ...v.birakilan].some((g) => g.pid === pid);
  if (!Number.isInteger(pid) || !known)
    return NextResponse.json({ error: apiError.pidNotQueued }, { status: 404, headers: TITLE });
  try {
    const r = await stop(pid);
    return NextResponse.json({ ok: true, ...r }, { headers: TITLE });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: TITLE });
  }
}
