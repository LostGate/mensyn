// Test yardımcısı: verilen klasörlerden birini komut satırında taşıyan (bu test koşusunun açtığı)
// süreçleri kapatır; kendi sürecine dokunmaz. Yalnız Windows (başka sistemde ağaç sinyali yeter).
// Döndürdüğü sayı kapatılan süreç sayısıdır.
import { spawnSync } from "node:child_process";

const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$dirs = $env:LEAK_DIRS -split '\\|' | Where-Object { $_ }
$n = 0
foreach ($p in Get-CimInstance Win32_Process) {
  if ($p.ProcessId -eq [int]$env:LEAK_EXCLUDE) { continue }
  $c = $p.CommandLine
  if (-not $c) { continue }
  foreach ($d in $dirs) {
    if ($c.IndexOf($d, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      Stop-Process -Id $p.ProcessId -Force; $n++; break
    }
  }
}
$n
`;

export function closeLeaks(directories: readonly string[]): number {
  if (process.platform !== "win32" || !directories.length) return 0;
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", SCRIPT], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 30_000,
    env: { ...process.env, LEAK_DIRS: directories.join("|"), LEAK_EXCLUDE: String(process.pid) },
  });
  return Number(r.stdout?.trim()) || 0;
}
