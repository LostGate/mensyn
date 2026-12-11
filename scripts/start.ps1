# Workspace'i başlatır: koordinatör servisi + web arayüzü (127.0.0.1:WEB_PORT).
#
# Kullanım:
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1              # kararlı (varsayılan)
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Gelistirme  # geliştirme (canlı yeniden yükleme)
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Sessiz      # çıktı yok (otomatik başlatma için)
#
# Kararlı modda web arayüzü gerekiyorsa derlenir (commit değiştiyse), servisler gizli çalışır ve
# çıktıları LOG_DIR altına yazılır. Ekip terminalleri ayrı bir süreçte (terminal sunucusu) çalışır;
# koordinatör açılınca yoksa başlatır, yeniden başlatmalarda kapanmaz. Kapatmak için: scripts\stop.ps1

param(
    [Alias('Gelistirme')][switch]$Dev,
    [Alias('Derle')][switch]$Build,
    [Alias('Sessiz')][switch]$Quiet
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Başka bir Mensyn kökünden devralınan ayarlar (ör. bir ekip terminalinden başlatılan ikinci kurulum)
# bu kurulumun .env'ini ezmesin: servisler DB_PATH/WEB_PORT/LOG_DIR'i ortamdan .env'e tercih eder
# (2026-12-07: deneme kurulumu canlı kurulumun veritabanını açtı). Kendi kökünden gelenler kalır.
$ownRoot = Split-Path -Parent $root
if ((Split-Path -Leaf $ownRoot) -eq "core") { $ownRoot = Split-Path -Parent $ownRoot }
function Test-Foreign([string]$path) {
    if (-not $path) { return $false }
    $full = try { [IO.Path]::GetFullPath($path).TrimEnd("\") } catch { return $true }
    return -not (($full + "\").StartsWith($ownRoot.TrimEnd("\") + "\", [StringComparison]::OrdinalIgnoreCase))
}
if ((Test-Foreign $env:WORKSPACE_ROOT) -or (Test-Foreign $env:DB_PATH) -or (Test-Foreign $env:LOG_DIR)) {
    Get-ChildItem env: | Where-Object { $_.Name -match '^(WORKSPACE_|DB_PATH$|LOG_DIR$|WEB_PORT$)' } | ForEach-Object { Remove-Item "env:$($_.Name)" }
}

# PATH sadeleştirme: ajan/güncelleme zincirinden çağrılınca PATH ~8 bin karakteri aşıyor ve cmd.exe
# `next`/`npx` bulamıyor (web açılmıyor). Yinelenenler atılır (apps/coordinator/src/plain-path.ts).
$seen = @{}
$env:Path = (($env:Path -split ";") | Where-Object {
        $k = $_.Trim().Replace("/", "\").TrimEnd("\").ToLowerInvariant()
        $k -and -not $seen.ContainsKey($k) -and ($seen[$k] = $true)
    }) -join ";"

function Say([string]$text) { if (-not $Quiet) { Write-Host $text } }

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

function Read-EnvValue([string]$key, [string]$default) {
    $envFile = Resolve-EnvFile $root
    if (-not (Test-Path $envFile)) { return $default }
    foreach ($line in Get-Content $envFile -Encoding UTF8) {
        if ($line -match "^\s*$key\s*=\s*([^#]*)") {
            $value = $Matches[1].Trim()
            if ($value) { return $value }
        }
    }
    return $default
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw "Node.js bulunamadı. Node.js 24 LTS kurulu olmalı."
}
$envTarget = Resolve-EnvFile $root
if (-not (Test-Path -LiteralPath $envTarget)) {
    New-Item -ItemType Directory -Force (Split-Path -Parent $envTarget) | Out-Null
    Copy-Item (Join-Path $root ".env.example") $envTarget
    Say ".env oluşturuldu (.env.example kopyası): $envTarget"
}
if (-not (Test-Path (Join-Path $root "node_modules"))) {
    Say "Bağımlılıklar kuruluyor..."
    npm install | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "npm install başarısız." }
}

$port = [int](Read-EnvValue "WEB_PORT" "4100")
$logDir = Read-EnvValue "LOG_DIR" (Join-Path $root "logs")
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# Aynı anda tek başlatma: oturum açılışında masaüstü uygulaması (ensureServices) ve Görev Zamanlayıcı
# birlikte çalışınca ikincisi birincinin yeni açtığı servisleri kapatıp yeniden açıyordu (2026-12-09
# 14:39/14:41: uzak bağlantı iki kez koptu). İkinci çağrı birincinin bitmesini bekler.
$startMutex = New-Object System.Threading.Mutex($false, "Local\Mensyn-start-$port")
try { [void]$startMutex.WaitOne([TimeSpan]::FromMinutes(6)) }
catch { } # önceki başlatma kilidi bırakmadan öldüyse (AbandonedMutex) kilit yine bizde

# Otomatik çağrılar (-Sessiz: oturum açılışı, masaüstü, "Yeniden başlat", güncelleme) servisler zaten
# sağlıklıysa dokunmaz; bilerek yeniden başlatmak için -Sessiz olmadan çalıştırın ya da önce stop.ps1.
if ($Quiet -and -not $Build) {
    try {
        $now = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/saglik" -TimeoutSec 5
        if ($now.ok -and $now.coordinator.alive) {
            "$(Get-Date -Format s) start: services already healthy; skipped (no restart)" |
                Add-Content -Path (Join-Path $logDir "start.log") -Encoding UTF8
            exit 0
        }
    }
    catch { }
}

$pidFile = Join-Path $root "scripts\.calisan.pids"
if (Test-Path $pidFile) {
    Say "Önceki çalışma kaydı var; önce durduruluyor (ekip terminalleri açık kalır)."
    & (Join-Path $PSScriptRoot "stop.ps1") -TerminallerKalsin | Out-Null
    Start-Sleep -Seconds 2
}

# Sürüm klasörü düzeni (Mensyn Aşama 3): yarıda kalmış güncelleme (süreç öldü, elektrik kesildi) varsa
# önce eski sürüme dönülür (scripts\core-update.mjs recover). Bağlantı değiştiyse (çıkış 10) bu betik
# artık eski sürümün betiğidir: kendini system yolundan yeniden açar. Servisler bu noktada kapalı.
$coreRoot = Split-Path -Parent $root
if ((Split-Path -Leaf $coreRoot) -eq "core") { $coreRoot = Split-Path -Parent $coreRoot }
if (Test-Path -LiteralPath (Join-Path $coreRoot "core\update-journal.json")) {
    $recoverOutput = & node (Join-Path $PSScriptRoot "core-update.mjs") recover --root $coreRoot 2>&1 | Out-String
    $recoverExit = $LASTEXITCODE
    "$(Get-Date -Format s) core-update recover: exit $recoverExit $($recoverOutput.Trim())" |
        Add-Content -Path (Join-Path $logDir "start.log") -Encoding UTF8
    if ($recoverExit -eq 10) {
        & (Join-Path $coreRoot "system\scripts\start.ps1") @PSBoundParameters
        exit $LASTEXITCODE
    }
}

$listening = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listening) {
    $owners = ($listening | Select-Object -ExpandProperty OwningProcess -Unique) -join ", "
    throw "Port $port zaten kullanımda (PID $owners). Önce o süreci kapatın."
}

# Veri dosya adları taşıması (Türkçe → İngilizce, scripts\data-migrate.mjs): yalnız soğuk başlangıçta,
# hiçbir servis çalışmazken. Terminal sunucusu açıksa (terminaller sürüyor) atlanır; hata başlatmayı
# engellemez, günlüğe yazılıp devam edilir.
$startLog = Join-Path $logDir "start.log"
function Write-StartLog([string]$text) {
    "$(Get-Date -Format s) $text" | Add-Content -Path $startLog -Encoding UTF8
}
try {
    $dbPath = Read-EnvValue "DB_PATH" ""
    if ($dbPath) {
        $dataFolder = Split-Path -Parent $dbPath
        $serverAlive = $false
        foreach ($candidate in @("team\terminal-server.json", "team\terminal-sunucusu.json", "ekip\terminal-server.json", "ekip\terminal-sunucusu.json")) {
            $infoPath = Join-Path $dataFolder $candidate
            if (-not (Test-Path $infoPath)) { continue }
            try {
                $info = Get-Content $infoPath -Raw -Encoding UTF8 | ConvertFrom-Json
                if (Get-Process -Id ([int]$info.pid) -ErrorAction SilentlyContinue) { $serverAlive = $true }
            }
            catch { }
        }
        if ($serverAlive) {
            Write-StartLog "data-migrate: terminal server is running; migration skipped (runs at the next cold start)"
        }
        else {
            $output = & node (Join-Path $PSScriptRoot "data-migrate.mjs") --data $dataFolder 2>&1 | Out-String
            Write-StartLog "data-migrate: exit $LASTEXITCODE`n$($output.TrimEnd())"
        }
    }
}
catch {
    Write-StartLog "data-migrate failed (start continues): $($_.Exception.Message)"
}

# Çekirdek / kullanıcı katmanı göçü (scripts\layer-setup.mjs): .env → <veri>\config\.env, <kök>\extensions
# iskeleti, setup.json'da mod. Yalnız soğuk başlangıçta (canlı güncelleme geri alınırsa eski kod .env'i
# eski yerde arar). Terminaller .env okumaz; açık olmaları engel değil. Hata başlatmayı engellemez.
try {
    $layerOutput = & node (Join-Path $PSScriptRoot "layer-setup.mjs") migrate --root (Split-Path -Parent $root) 2>&1 | Out-String
    Write-StartLog "layer-setup: exit $LASTEXITCODE`n$($layerOutput.TrimEnd())"
}
catch {
    Write-StartLog "layer-setup failed (start continues): $($_.Exception.Message)"
}

$procs = @()
if ($Dev) {
    foreach ($svc in @("coordinator", "web")) {
        $cmd = "`$Host.UI.RawUI.WindowTitle = 'Mensyn $svc (geliştirme)'; Set-Location '$root'; npm run dev:$svc"
        $p = Start-Process -FilePath "powershell.exe" `
            -ArgumentList @("-NoExit", "-ExecutionPolicy", "Bypass", "-Command", $cmd) `
            -WorkingDirectory $root -WindowStyle Minimized -PassThru
        $procs += "$svc=$($p.Id)"
        Say "$svc başlatıldı (geliştirme, PID $($p.Id))"
    }
}
else {
    # Web arayüzü: etkin derleme (.next / .next-b, web-build.ps1) bu commit'e ait değilse yeniden derlenir.
    . (Join-Path $PSScriptRoot "web-build.ps1")
    $head = (git -C $root rev-parse HEAD 2>$null)
    $active = Get-WebActive $root
    if ($Build -or -not (Test-Path (Join-Path $root "apps\web\$active\BUILD_ID")) -or (Get-WebStamp $root $active) -ne $head) {
        Say "Web arayüzü derleniyor ($active)..."
        Invoke-WebBuild $root $active (Join-Path $logDir "web-build.log")
        Set-WebActive $root $active
    }
    foreach ($svc in @("coordinator", "web")) {
        $log = Join-Path $logDir "$svc-output.log"
        $p = Start-Process -FilePath "cmd.exe" `
            -ArgumentList @("/c", "npm run start:$svc >> `"$log`" 2>&1") `
            -WorkingDirectory $root -WindowStyle Hidden -PassThru
        $procs += "$svc=$($p.Id)"
        Say "$svc başlatıldı (PID $($p.Id), günlük: $log)"
    }
}
$procs -join "`n" | Set-Content -Path $pidFile -Encoding ascii

# Sağlık kontrolü: web ayağa kalkıp koordinatör kalp atışı gelene kadar bekle (en fazla 90 sn).
$url = "http://127.0.0.1:$port"
$healthy = $false
for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep -Seconds 2
    try {
        $health = Invoke-RestMethod -Uri "$url/api/saglik" -TimeoutSec 5
        if ($health.ok -and $health.coordinator.alive) { $healthy = $true; break }
    }
    catch { }
}
if (-not $healthy) {
    throw "Mensyn sağlık kontrolünden geçmedi. Günlükler: $logDir"
}

Say ""
Say "Mensyn hazır: $url  (sürüm $($health.version), $($health.commit), $($health.mode))"

# Ertelenmiş masaüstü güncellemesi (deps-install.ps1): masaüstü uygulaması kapalıysa şimdi tamamlanır.
# Açıksa dokunulmaz; uygulama kapanırken kendisi tamamlatır. Hata başlangıcı düşürmez.
try {
    . (Join-Path $PSScriptRoot "deps-install.ps1")
    if (Get-DesktopPending $root) {
        $desktop = Complete-DesktopDeps $root (Join-Path $logDir "update.log")
        Write-StartLog "desktop deps: $desktop"
    }
}
catch { Write-StartLog "desktop deps failed (start continues): $($_.Exception.Message)" }
