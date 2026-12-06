// Onay kartları listesi (sayfa dışı istemciler: mobil, sesli mod). Bekleyen sayı + okuma özeti.
import { NextResponse } from "next/server";
import { alternativeList } from "@workspace/db";
import { pendingApproval, approvalCards, approvalSummaryText } from "@/lib/approvals";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  const all = new URL(request.url).searchParams.has("all");
  const cards = approvalCards(all).map((k) => ({
    ...k,
    alternatives: alternativeList(k),
  }));
  return NextResponse.json({ pending: pendingApproval(), summary: approvalSummaryText(), cards });
}
