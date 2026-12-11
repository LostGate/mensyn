// İlk açılış kontrol listesi: GET kartın durumu (görünür mü + sinyaller; hepsi hazırsa kart kapanır),
// POST { action }: "signin" Claude giriş penceresini açar, "show" kartı yeniden açar (Ayarlar),
// "hide" kartı kapatır (karttaki Gizle).
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checklistFlag,
  checklistStatus,
  openSignInWindow,
  setChecklistFlag,
} from "@/lib/setup-checklist-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "cache-control": "no-store" };

export function GET() {
  return NextResponse.json(checklistStatus(), { headers: noStore });
}

const body = z.object({ action: z.enum(["signin", "show", "hide"]) });

export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
  const { action } = parsed.data;
  if (action === "signin") {
    const ok = openSignInWindow();
    return NextResponse.json({ ok }, { status: ok ? 200 : 501, headers: noStore });
  }
  setChecklistFlag(action === "show" ? "active" : "done");
  return NextResponse.json({ ok: true, flag: checklistFlag() }, { headers: noStore });
}
