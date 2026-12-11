// "Klasörde aç": teslim dosyasını Windows Gezgini'nde seçili gösterir. Yalnızca aynı kökenden gelen
// JSON isteği kabul edilir (başka sitelerin localhost'a istek atmasını engeller).
import { spawn } from "node:child_process";
import { NextResponse } from "next/server";
import { z } from "zod";
import { submitOrArchive } from "@workspace/shared/teslim-arsivi";
import { currentData } from "@/lib/deliveries";
import { sameOrigin } from "@/lib/origin";
import { getDeliveryRoots } from "@/lib/queries";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({
  project: z.string().min(1).max(64),
  path: z.string().min(1).max(1000),
});

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: apiError.invalidOrigin }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "JSON gerekli" }, { status: 415 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: apiError.invalidRequest }, { status: 400 });
  // Arşivdeki dosya da açılabilir (Gezgin arşivdeki yerini gösterir).
  const file = submitOrArchive(
    getDeliveryRoots(),
    currentData(),
    parsed.data.project,
    parsed.data.path.split("/"),
  );
  if (!file) return NextResponse.json({ error: apiError.noFile }, { status: 404 });
  if (process.platform !== "win32") {
    return NextResponse.json({ error: apiError.onlyWindows }, { status: 501 });
  }
  // Gezgin /select argümanını kendisi ayrıştırır; yol tırnak içinde, ayrıştırma elle.
  const child = spawn("explorer.exe", [`/select,"${file}"`], {
    detached: true,
    stdio: "ignore",
    windowsVerbatimArguments: true,
    // pencere-acik: Gezgin penceresi kullanıcı isteğiyle görünür açılır (windowsHide yok).
  });
  child.on("error", () => {});
  child.unref();
  return NextResponse.json({ ok: true });
}
