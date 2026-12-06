# Claude çağrılarının arka ucunu değiştirir: .env'deki CLAUDE_BACKEND satırını yazar ve koordinatörü
# yeniden başlatır (terminaller ve Claude Code oturumları açık kalır).
#
#   powershell -ExecutionPolicy Bypass -File scripts\claude-backend.ps1 sdk   # eski yol (Agent SDK)
#   powershell -ExecutionPolicy Bypass -File scripts\claude-backend.ps1 cli   # kurulu claude (varsayılan)
#
# Tek ayar bütün alanları birlikte değiştirir: koordinatör sohbeti, sohbet ve yapısal çağrılar, tek
# atışlık çağrılar, sesli ön cevap, kullanım göstergesi. Yeniden başlatma live-update.ps1 ile yapılır
# (ayrık süreç, sağlık kontrolü); ilerleme LOG_DIR\update.log dosyasındadır.

param(
    [Parameter(Mandatory = $true, Position = 0)][ValidateSet("sdk", "cli")][string]$Backend,
    # Yalnız deneme: başka bir .env dosyası ve yeniden başlatmasız çalışma.
    [string]$EnvFile,
    [switch]$NoRestart
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
# Ayar dosyası: <kök>\data\config\.env (yeni yer; eski düzende veri\config), yoksa system\.env.
# Kural packages\shared\src\yerlesim.mjs envFileFor ile aynı. İkisi de yoksa veri klasörü varsa yeni yer.
function Resolve-EnvFile([string]$systemDir) {
    $kok = Split-Path -Parent $systemDir
    # Sürüm klasöründen (<kök>\core\v0.5.0) çağrıldıysa kök core'un üstü (yerlesim.mjs logicalSystemDir).
    if ((Split-Path -Leaf $kok) -eq "core" -and (Test-Path -LiteralPath (Join-Path (Split-Path -Parent $kok) "system"))) { $kok = Split-Path -Parent $kok }
    foreach ($d in @("data", "veri")) {
        $p = Join-Path $kok "$d\config\.env"
        if (Test-Path -LiteralPath $p) { return $p }
    }
    $old = Join-Path $systemDir ".env"
    if (Test-Path -LiteralPath $old) { return $old }
    foreach ($d in @("data", "veri")) {
        if (Test-Path -LiteralPath (Join-Path $kok $d)) { return (Join-Path $kok "$d\config\.env") }
    }
    return $old
}

if (-not $EnvFile) { $EnvFile = Resolve-EnvFile $root }
if (-not (Test-Path $EnvFile)) { throw ".env not found: $EnvFile" }

# Var olan satır(lar) atılır, yenisi sona eklenir. BOM'suz UTF-8: ilk anahtarın adı bozulmasın.
$lines = @([System.IO.File]::ReadAllLines($EnvFile) | Where-Object { $_ -notmatch '^\s*CLAUDE_BACKEND\s*=' })
while ($lines.Count -gt 0 -and -not $lines[$lines.Count - 1].Trim()) {
    $lines = @($lines | Select-Object -First ($lines.Count - 1))
}
$lines += "CLAUDE_BACKEND=$Backend"
[System.IO.File]::WriteAllLines($EnvFile, [string[]]$lines, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "CLAUDE_BACKEND=$Backend written to $EnvFile"

if ($NoRestart) { exit 0 }

$head = (git -C $root rev-parse HEAD).Trim()
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "live-update.ps1") -Previous $head -Target $head
if ($LASTEXITCODE -ne 0) { throw "Could not restart the coordinator (exit $LASTEXITCODE)" }
Write-Host "Coordinator is restarting (about 1 minute); backend: $Backend"
