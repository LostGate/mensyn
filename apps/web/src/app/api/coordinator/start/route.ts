// "Koordinatör kapalı" bandındaki "Yeniden başlat": masaüstü uygulamasının açılışta yaptığını yapar
// (apps/desktop/main.cjs ensureServices): scripts\start.ps1 -Sessiz gizli konsolda çalışır, servisleri
// kapatıp yeniden açar. Yalnız koordinatör gerçekten kapalıyken çalışır; arayüz sonra kendiliğinden bağlanır.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { NextResponse } from "next/server";
import { coordinatorIsDown } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function POST() {
  if (!coordinatorIsDown()) return NextResponse.json({ ok: true, zatenAcik: true });
  // Arayüzün çalıştığı kopyanın betiği (apps/web → depo kökü); canlıda <kök>\sistem.
  const root = resolve(process.cwd(), "..", "..");
  const script = join(root, "scripts", "start.ps1");
  if (process.platform !== "win32" || !existsSync(script)) {
    return NextResponse.json({ ok: false }, { status: 501 });
  }
  // detached kullanılmaz: konsolsuz powershell 5.1 hiçbir şey yapmadan çıkıyor (main.cjs notu).
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Sessiz"],
    { cwd: root, stdio: "ignore", windowsHide: true },
  );
  child.unref();
  return NextResponse.json({ ok: true });
}
