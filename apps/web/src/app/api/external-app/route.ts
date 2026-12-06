// Ayrı masaüstü uygulamasını açar (kenar çubuğu girişi). Yalnız bilinen uygulamalar; kurulumun bıraktığı
// Başlat menüsü kısayolu çalıştırılır (uygulama açıksa kendi penceresini öne getirir). Kurulu değilse 404.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { NextResponse } from "next/server";
import { shortcutPath } from "@/lib/external-app";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const name = new URL(request.url).searchParams.get("name") ?? "";
  const lnk = shortcutPath(name);
  if (!lnk) return NextResponse.json({ error: "bilinmeyen uygulama" }, { status: 404 });
  if (process.platform !== "win32" || !existsSync(lnk))
    return NextResponse.json({ error: apiError.appNotInstalled }, { status: 404 });
  const child = spawn("explorer.exe", [lnk], {
    detached: true,
    stdio: "ignore",
    // pencere-acik: kullanıcı isteğiyle uygulama penceresi açılır (windowsHide yok).
  });
  child.on("error", () => {});
  child.unref();
  return NextResponse.json({ ok: true });
}
