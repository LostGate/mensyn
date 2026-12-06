// "Var olan klasörü seç": bu bilgisayarda Windows'un klasör seçme penceresini açar, seçilen yolu döner.
// Sunucu yalnız 127.0.0.1'de çalışır; pencere kullanıcının kendi masaüstünde açılır.
import { execFile } from "node:child_process";
import { NextResponse } from "next/server";
import { select } from "@/lib/language";

export const dynamic = "force-dynamic";

// Pencere başlığı o anki arayüz dilinde (lib/dil.ts); tek tırnak içinde, kesme işareti yok.
const script = () => `
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$sahip = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0 }
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = '${select("Proje klasörünü seçin", "Choose the project folder")}'
$d.ShowNewFolderButton = $true
if ($d.ShowDialog($sahip) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }
$sahip.Dispose()
`;

export async function POST() {
  if (process.platform !== "win32") {
    return NextResponse.json({ error: "yok" }, { status: 501 });
  }
  const code = Buffer.from(script(), "utf16le").toString("base64");
  const path = await new Promise<string | null>((res) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-STA", "-NonInteractive", "-EncodedCommand", code],
      { windowsHide: true, timeout: 10 * 60_000, encoding: "utf8" },
      (error, output) => res(error ? null : output.trim() || null),
    );
  });
  return NextResponse.json({ path });
}
