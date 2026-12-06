// Dosyaları kalıcı silmek yerine Windows Geri Dönüşüm Kutusu'na gönderir (geri alınabilir).
// Yollar komut satırına değil ortam değişkenine JSON olarak verilir (tırnak/enjeksiyon sorunu yok).
import { execFile } from "node:child_process";

const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName Microsoft.VisualBasic",
  "$yollar = $env:WS_TO_DELETE | ConvertFrom-Json",
  "foreach ($y in $yollar) {",
  "  if (Test-Path -LiteralPath $y -PathType Container) {",
  "    [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($y, 'OnlyErrorDialogs', 'SendToRecycleBin')",
  "  } else {",
  "    [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($y, 'OnlyErrorDialogs', 'SendToRecycleBin')",
  "  }",
  "}",
].join("\n");

/** Mutlak yolları (dosya ya da klasör) Geri Dönüşüm Kutusu'na taşır; hata olursa reddeder. */
export function backToReturnSend(paths: string[]): Promise<void> {
  if (process.platform !== "win32") {
    return Promise.reject(new Error("Geri Dönüşüm Kutusu yalnızca Windows'ta"));
  }
  return new Promise((ok, error) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT],
      {
        env: { ...process.env, WS_TO_DELETE: JSON.stringify(paths) },
        windowsHide: true,
        timeout: 60_000,
      },
      (err, _out, stderr) => (err ? error(new Error(stderr.trim() || err.message)) : ok()),
    );
  });
}
