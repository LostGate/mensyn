# Workspace'e yalnızca Tailscale ağınızdan (dizüstü, telefon) HTTPS ile erişim (PLAN 7).
# İnternete açık port yoktur: `tailscale serve` yalnızca tailnet içinden erişilebilir.
#
# Önkoşullar (Direktör yapar):
#   1. Tailscale kurulu ve oturum açık (bu bilgisayarda ve erişecek cihazlarda).
#   2. Tailscale yönetim panelinde MagicDNS ve HTTPS sertifikaları açık
#      (Admin console → DNS → "Enable HTTPS").
#
# Kullanım:
#   powershell -ExecutionPolicy Bypass -File scripts\tailscale-access.ps1          # aç
#   powershell -ExecutionPolicy Bypass -File scripts\tailscale-access.ps1 -Durum   # durum
#   powershell -ExecutionPolicy Bypass -File scripts\tailscale-access.ps1 -Kapat   # kapat

param(
    [Alias('Kapat')][switch]$Close,
    [Alias('Durum')][switch]$Status
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot

$cmd = Get-Command tailscale -ErrorAction SilentlyContinue
$ts = if ($cmd) { $cmd.Source } else { $null }
if (-not $ts) {
    $candidate = "C:\Program Files\Tailscale\tailscale.exe"
    if (Test-Path $candidate) { $ts = $candidate }
}
if (-not $ts) {
    throw "Tailscale bulunamadı. Önce Tailscale'i kurup oturum açın (https://tailscale.com/download)."
}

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

$port = 4100
$envFile = Resolve-EnvFile $root
if (Test-Path $envFile) {
    $line = Get-Content $envFile -Encoding UTF8 | Where-Object { $_ -match "^\s*WEB_PORT\s*=\s*(\d+)" } | Select-Object -First 1
    if ($line -and $line -match "^\s*WEB_PORT\s*=\s*(\d+)") { $port = [int]$Matches[1] }
}

# Uzak erişim anahtarı (.env WORKSPACE_REMOTE_ACCESS): web ve koordinatör tailnet isteğini yalnızca "on"
# iken kabul eder. Yeni kurulumda "off"; bu betik açarken "on", kapatırken "off" yazar.
function Set-RemoteAccess([string]$value) {
    $lines = if (Test-Path $envFile) { @(Get-Content $envFile -Encoding UTF8) } else { @() }
    $found = $false
    $lines = @($lines | ForEach-Object {
        if ($_ -match "^\s*WORKSPACE_REMOTE_ACCESS\s*=") { $found = $true; "WORKSPACE_REMOTE_ACCESS=$value" } else { $_ }
    })
    if (-not $found) { $lines += "WORKSPACE_REMOTE_ACCESS=$value" }
    [IO.File]::WriteAllText($envFile, (($lines -join "`r`n") + "`r`n"), (New-Object Text.UTF8Encoding $false))
    Write-Host "WORKSPACE_REMOTE_ACCESS=$value (.env). Mensyn yeniden başlayınca geçerli olur."
}

if ($Status) { & $ts serve status; exit $LASTEXITCODE }
if ($Close) {
    & $ts serve reset
    $code = $LASTEXITCODE
    Set-RemoteAccess "off"
    Write-Host "Tailscale erişimi kapatıldı."
    exit $code
}

# Arayüz kökte; sohbet, sesli mod ve terminal ws'leri aynı köken altında (HTTPS → wss) WEB_PORT+1'e
# aktarılır. Hepsi yalnız tailnet içinden; koordinatör ve web yalnızca izinli Tailscale hesabını kabul eder.
$wsPort = $port + 1
& $ts serve --bg --https=443 "http://127.0.0.1:$port"
if ($LASTEXITCODE -ne 0) { throw "tailscale serve başarısız (HTTPS sertifikaları açık mı?)." }
foreach ($path in @("/sohbet", "/ses", "/terminal")) {
    & $ts serve --bg --https=443 --set-path=$path "http://127.0.0.1:$wsPort$path"
    if ($LASTEXITCODE -ne 0) { throw "tailscale serve ($path) başarısız." }
}
Set-RemoteAccess "on"
Write-Host ""
& $ts serve status
Write-Host ""
Write-Host "Mensyn'e tailnet'teki cihazlardan yukarıdaki https://…ts.net adresiyle erişebilirsiniz."
