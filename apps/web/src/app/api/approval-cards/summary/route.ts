// "Bekleyen onayları oku": sesli mod ve koordinatör için tek paragraf düz metin + sayı.
import { NextResponse } from "next/server";
import { pendingApproval, approvalSummaryText } from "@/lib/approvals";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  return NextResponse.json({ count: pendingApproval(), text: approvalSummaryText() });
}
