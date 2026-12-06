// Teslimler'de her iş tek dosya: teslim kökündeki (proje `teslim\`, Genel `veri\ciktilar\`) bir klasör
// birden çok dosya içeriyorsa `<klasör>.zip` olur, klasör Geri Dönüşüm Kutusu'na gider. Yazımı süren
// klasöre dokunulmaz: en yeni dosyası SESSIZ_MS'den eskiyse paketlenir. Zip zaten varsa (iş ikinci kez
// teslim edildi) yeni dosyalar ona eklenir, aynı adlı girdiler yenilenir.
import { execFile } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { type DeliveryRoot, clearDeliveriesCache, deliveryDir } from "./deliveries";
import { backToReturnSend } from "./recycle";
import { helperLibText } from "./strings-lib";

/** Klasörün son dosyasından sonra bu kadar süre geçmeden paketlenmez (ajan hâlâ yazıyor olabilir). */
export const SILENT_MS = 10 * 60_000;
/** Arka plan paketleme en fazla bu sıklıkla denenir. */
const INTERVAL_MS = 60_000;

export interface PackageCandidate {
  /** Paketlenecek klasörün mutlak yolu. */
  klasor: string;
  /** Hedef zip: klasörün yanında `<ad>.zip`. */
  zip: string;
  dosyaSayisi: number;
}

function files(dir: string): { sayi: number; enYeni: number } {
  let number = 0;
  let newest = 0;
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        number++;
        newest = Math.max(newest, statSync(full).mtimeMs);
      }
    }
  };
  walk(dir);
  return { sayi: number, enYeni: newest };
}

/** Paketlenmesi gereken klasörler: kökteki, gizli olmayan, ≥2 dosyalı ve sessizleşmiş klasörler. */
export function packageCandidates(
  roots: DeliveryRoot[],
  now = Date.now(),
  silentMs = SILENT_MS,
): PackageCandidate[] {
  const out: PackageCandidate[] = [];
  for (const root of roots) {
    const dir = deliveryDir(root);
    if (!existsSync(dir)) continue;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith(".") || root.skip?.test(e.name)) continue;
      const folder = join(dir, e.name);
      let d;
      try {
        d = files(folder);
      } catch {
        continue;
      }
      if (d.sayi < 2 || now - d.enYeni < silentMs) continue;
      out.push({ klasor: folder, zip: `${folder}.zip`, dosyaSayisi: d.sayi });
    }
  }
  return out;
}

// Girdi adları "/" ile (Windows Gezgini ve diğer araçlar için); var olan zip'e ekler/yeniler.
const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName System.IO.Compression",
  "Add-Type -AssemblyName System.IO.Compression.FileSystem",
  "$is = $env:WS_PACKAGE | ConvertFrom-Json",
  "foreach ($p in $is) {",
  "  $kok = (Get-Item -LiteralPath $p.klasor).FullName.TrimEnd('\\') + '\\'",
  "  $mod = if (Test-Path -LiteralPath $p.zip) { 'Update' } else { 'Create' }",
  "  $z = [IO.Compression.ZipFile]::Open($p.zip, $mod)",
  "  try {",
  "    Get-ChildItem -LiteralPath $p.klasor -Recurse -File -Force | ForEach-Object {",
  "      $ad = $_.FullName.Substring($kok.Length).Replace('\\', '/')",
  "      if ($mod -eq 'Update') { $eski = $z.GetEntry($ad); if ($eski) { $eski.Delete() } }",
  "      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $_.FullName, $ad, 'Optimal')",
  "    }",
  "  } finally { $z.Dispose() }",
  "}",
].join("\n");

function zip(candidates: PackageCandidate[]): Promise<void> {
  return new Promise((ok, error) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT],
      {
        env: { ...process.env, WS_PACKAGE: JSON.stringify(candidates) },
        windowsHide: true,
        timeout: 15 * 60_000,
      },
      (err, _out, stderr) => (err ? error(new Error(stderr.trim() || err.message)) : ok()),
    );
  });
}

/**
 * Adayları zip'ler, sonra klasörleri kaldırır (varsayılan: Geri Dönüşüm Kutusu). Zip yazılamazsa
 * klasörlere dokunulmaz. Paketlenen klasör sayısını döndürür.
 */
export async function packUp(
  candidates: PackageCandidate[],
  remove: (paths: string[]) => Promise<void> = backToReturnSend,
): Promise<number> {
  if (candidates.length === 0) return 0;
  if (process.platform !== "win32") throw new Error(helperLibText.packagingWindows);
  await zip(candidates);
  const ready = candidates.filter((a) => existsSync(a.zip) && statSync(a.zip).size > 0);
  await remove(ready.map((a) => a.klasor));
  return ready.length;
}

let lastAttempt = 0;
let inProgress = false;

/** Teslimler listesi istendiğinde arka planda çağrılır: dakikada en çok bir kez, aynı anda tek iş. */
export function packageInBackground(roots: DeliveryRoot[], now = Date.now()): void {
  if (process.platform !== "win32" || inProgress || now - lastAttempt < INTERVAL_MS) return;
  lastAttempt = now;
  let candidates: PackageCandidate[];
  try {
    candidates = packageCandidates(roots, now);
  } catch {
    return;
  }
  if (candidates.length === 0) return;
  inProgress = true;
  packUp(candidates)
    .catch((e: unknown) => console.error("[delivery-package]", e))
    .finally(() => {
      inProgress = false;
      clearDeliveriesCache();
    });
}
