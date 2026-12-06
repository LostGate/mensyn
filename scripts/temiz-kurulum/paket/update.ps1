# Workspace güncelleme betiği. GUNCELLE.cmd çift tıklanınca çalışır.
#
# Yalnız sistem kodunu (C:\Workspace\sistem) bu paketteki sürümle değiştirir. Veri, hafıza, profil,
# projeler, .env ve oturumlar olduğu gibi kalır. Sistemin kendi hafıza klasörü (.memory; eski adı .hafiza) de korunur.
# Hata olursa kod ve veritabanı önceki hâline döner.
#
# Deneme için (servisler başlatılmaz, doğrulama derleme denetimiyle yapılır):
#   powershell -ExecutionPolicy Bypass -File update.ps1 -Kok D:\deneme\Workspace -BaslatmaYok [-DenemeHata]

param(
    [Alias('Kok')][string]$Root = "C:\Workspace",
    [Alias('BaslatmaYok')][switch]$NoStart,
    [Alias('Zorla')][switch]$Force,
    [Alias('DenemeHata')][switch]$SimulateError
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$pkg = $PSScriptRoot
# Yeni kurulum İngilizce düzende (system\, data\); eski kurulum sistem\, veri\ ile sürer.
$system = if (Test-Path (Join-Path $Root "system\.git")) { Join-Path $Root "system" } else { Join-Path $Root "sistem" }
$dataDir = if (Test-Path (Join-Path $Root "data")) { Join-Path $Root "data" } else { Join-Path $Root "veri" }

function Step([string]$t) { Write-Host ""; Write-Host "==> $t" -ForegroundColor Cyan }
function Info([string]$t) { Write-Host "    $t" }
function Invoke-Git { & git -C $system @args; if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') başarısız." } }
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

function Get-EnvValue([string]$key, [string]$defaultVal) {
    $file = Resolve-EnvFile $system
    if (Test-Path $file) {
        foreach ($line in Get-Content $file -Encoding UTF8) {
            if ($line -match "^\s*$key\s*=\s*([^#]*)") { $d = $Matches[1].Trim(); if ($d) { return $d } }
        }
    }
    return $defaultVal
}
function Invoke-Script([string]$name, [string[]]$argList = @()) {
    powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $system "scripts\$name") @argList
    return $LASTEXITCODE
}
function Install-Packages {
    Push-Location $system
    try {
        npm ci --no-audit --no-fund --loglevel=error
        if ($LASTEXITCODE -ne 0) { throw "npm ci başarısız." }
        # npm ci electron ikilisini indirmiyor (kilit dosyasında kurulum betiği işaretsiz); install.js kuruluysa hemen çıkar.
        if (Test-Path "node_modules\electron\install.js") {
            node node_modules\electron\install.js
            if ($LASTEXITCODE -ne 0) { throw "Electron indirilemedi." }
        }
    }
    finally { Pop-Location }
}

if (-not (Test-Path (Join-Path $system ".git"))) { throw "$system bulunamadı. Önce kurulum paketindeki KUR.cmd ile kurun." }
# Sürüm türü korunur: büro kurulumuna tam paket (ya da tersi) uygulanmaz.
function Read-Kind([string]$folder) { $d = Join-Path $folder "TUR.txt"; if (Test-Path $d) { (Get-Content $d -Raw).Trim() } else { "tam" } }
$packageType = Read-Kind $pkg
$installedKind = Read-Kind $system
if ($packageType -ne $installedKind) {
    throw "Bu güncelleme paketi '$packageType' sürümü için; bu bilgisayarda '$installedKind' kurulu. Doğru paketi (workspace-$(if ($installedKind -eq 'buro') { 'buro-' })guncelleme-…zip) kullanın."
}
$fresh = (Get-Content (Join-Path $pkg "SURUM.txt") -Raw).Trim()
$oldVersionFile = Join-Path $system "SURUM.txt"
$oldVersion = if (Test-Path $oldVersionFile) { (Get-Content $oldVersionFile -Raw).Trim() } else { "?" }
Write-Host "Mensyn güncellemesi: $oldVersion → $fresh" -ForegroundColor White
if ($oldVersion -eq $fresh -and -not $Force) { Write-Host "Zaten bu sürüm kurulu."; exit 0 }

$logDir = Get-EnvValue "LOG_DIR" (Join-Path $dataDir "logs")
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$time = Get-Date -Format "yyyyMMdd-HHmmss"
Start-Transcript -Path (Join-Path $logDir "guncelleme-$time.log") | Out-Null

$old = $null
$backup = $null
$lockChanged = $false
$started = $false
try {
    if ((& git -C $system rev-parse --abbrev-ref HEAD) -ne "main") { throw "Sistem deposu main dalında değil; güncelleme yapılmadı." }

    if (-not $NoStart) {
        Step "Mensyn durduruluyor"
        Invoke-Script "stop.ps1" | Out-Null
        Start-Sleep -Seconds 2
    }

    Step "Yedek"
    if (& git -C $system status --porcelain) {
        Invoke-Git add -A
        Invoke-Git commit -q -m "Save local changes before update"
        Info "Kaydedilmemiş değişiklikler commit'lendi."
    }
    $old = (& git -C $system rev-parse HEAD).Trim()
    Info "Önceki kod: $old"
    $db = Get-EnvValue "DB_PATH" (Join-Path $dataDir "workspace.db")
    $backupName = if ((Test-Path (Join-Path $dataDir "backups")) -or ($dataDir -notlike "*\veri")) { "backups" } else { "yedek" }
    $backup = Join-Path $dataDir "$backupName\guncelleme-$time"
    New-Item -ItemType Directory -Force -Path $backup | Out-Null
    foreach ($extra in @("", "-wal", "-shm")) {
        if (Test-Path "$db$extra") { Copy-Item "$db$extra" $backup }
    }
    Info "Veritabanı yedeği: $backup"

    Step "Sistem kodu değiştiriliyor"
    # İzlenen dosyalar silinir (.memory/.hafiza hariç), yeni sürüm kopyalanır. Git dışı dosyalar
    # (.env, node_modules, derleme çıktıları) yerinde kalır.
    # Korunan: sistemin .memory (eski .hafiza) klasörü (güncelleme paketinde yoktur).
    $tracked = (& git -C $system ls-files -z) -split "`0" |
        Where-Object { $_ -and -not $_.StartsWith(".memory/") -and -not $_.StartsWith(".hafiza/") }
    foreach ($path in $tracked) {
        $full = Join-Path $system $path
        if (Test-Path -LiteralPath $full) { Remove-Item -LiteralPath $full -Force }
    }
    robocopy (Join-Path $pkg "sistem") $system /E /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Yeni sürüm kopyalanamadı (robocopy $LASTEXITCODE)." }
    Invoke-Git add -A
    Invoke-Git commit -q --allow-empty -m "Update Mensyn to $fresh"
    & git -C $system diff --quiet $old HEAD -- package-lock.json
    $lockChanged = $LASTEXITCODE -ne 0

    if ($lockChanged) {
        Step "Paketler yenileniyor"
        Install-Packages
    }
    else { Info "Paket listesi değişmedi; paketler aynı kaldı." }

    if ($SimulateError) { throw "Deneme: bilerek oluşturulan hata (geri dönüş denemesi)." }

    if ($NoStart) {
        Step "Doğrulama (derleme denetimi)"
        Push-Location $system
        try { npm run typecheck --silent; if ($LASTEXITCODE -ne 0) { throw "Derleme denetimi başarısız." } }
        finally { Pop-Location }
    }
    else {
        Step "Mensyn başlatılıyor (arayüz yeniden derlenir)"
        $started = $true
        if ((Invoke-Script "start.ps1") -ne 0) { throw "Yeni sürüm sağlık kontrolünden geçmedi." }
    }
    Write-Host ""
    Write-Host "Güncelleme tamamlandı: $fresh" -ForegroundColor Green
}
catch {
    Write-Host ""
    Write-Host "Güncelleme başarısız: $($_.Exception.Message)" -ForegroundColor Red
    if ($old) {
        Write-Host "Önceki sürüme dönülüyor..." -ForegroundColor Yellow
        if ($started) { Invoke-Script "stop.ps1" | Out-Null; Start-Sleep -Seconds 2 }
        & git -C $system reset -q --hard $old
        & git -C $system clean -fdq
        if ($backup) {
            foreach ($extra in @("", "-wal", "-shm")) {
                $copy = Join-Path $backup ((Split-Path $db -Leaf) + $extra)
                if (Test-Path $copy) { Copy-Item $copy "$db$extra" -Force }
                elseif (Test-Path "$db$extra") { Remove-Item "$db$extra" -Force }
            }
        }
        if ($lockChanged) { try { Install-Packages } catch { Write-Warning "Paketler geri yüklenemedi: $($_.Exception.Message)" } }
        if (-not $NoStart) { Invoke-Script "start.ps1" | Out-Null }
        Write-Host "Önceki sürüm geri yüklendi ($oldVersion)." -ForegroundColor Yellow
    }
    Stop-Transcript | Out-Null
    exit 1
}
Stop-Transcript | Out-Null
