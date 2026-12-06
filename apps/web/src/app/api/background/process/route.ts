// Arka plan komutunun kök süreci (PID, başlangıç): pencere bir komutu seçince bir kez sorar.
import { NextResponse } from "next/server";
import { claudeProcesses, findCommandProcess } from "@/lib/background-process";
import { findCommand } from "@/lib/background-server";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const k = findCommand(q.get("rol") ?? "", q.get("id") ?? "");
  if (!k) return NextResponse.json({ error: apiError.noCommand }, { status: 404 });
  const s = findCommandProcess(await claudeProcesses(), k.rol, k.komut, Date.parse(k.zaman));
  return s
    ? NextResponse.json(s, { headers: { "cache-control": "no-store" } })
    : NextResponse.json({ error: apiError.noProcess }, { status: 404 });
}
