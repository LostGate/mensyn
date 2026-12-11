# Ertelenmiş masaüstü güncellemesini tamamlar (deps-install.ps1 Complete-DesktopDeps).
# Masaüstü uygulaması kapanırken (apps/desktop/pending-update.cjs) gizli konsolda başlatır; elle de
# çalıştırılabilir. Uygulamayı kapatmaz, açmaz, pencereye dokunmaz: yalnız kapanmasını bekler.
#
# Elle: powershell -ExecutionPolicy Bypass -File scripts\desktop-deps.ps1

param(
    # Kapanması beklenen masaüstü uygulaması süreci (0 = bekleme).
    [int]$WaitPid = 0
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot "deps-install.ps1")

$pending = Get-DesktopPending $root
if (-not $pending) { exit 0 }
$log = "$($pending.log)"
if (-not $log -or -not (Test-Path -LiteralPath (Split-Path -Parent $log))) { $log = Join-Path $env:TEMP "mensyn-desktop-deps.log" }

function Log([string]$message) {
    $line = "$(Get-Date -Format s) [masaustu $PID] $message"
    for ($i = 0; $i -lt 10; $i++) {
        try { $line | Add-Content -Path $log -Encoding UTF8 -ErrorAction Stop; return }
        catch { Start-Sleep -Milliseconds 300 }
    }
}

# PATH sadeleştirme (live-update.ps1 ile aynı): uzun PATH'te cmd.exe npm'i bulamıyor.
$seen = @{}
$env:Path = (($env:Path -split ";") | Where-Object {
        $k = $_.Trim().Replace("/", "\").TrimEnd("\").ToLowerInvariant()
        $k -and -not $seen.ContainsKey($k) -and ($seen[$k] = $true)
    }) -join ";"

if ($WaitPid -gt 0) {
    try { Wait-Process -Id $WaitPid -Timeout 60 -ErrorAction SilentlyContinue } catch { }
}

# Canlı güncellemeyle aynı kilit: iki npm install üst üste koşmasın.
$lock = New-Object System.Threading.Mutex($false, (Get-UpdateLockName $root))
$held = $false
try {
    try { $held = $lock.WaitOne([TimeSpan]::FromMinutes(20)) }
    catch [System.Threading.AbandonedMutexException] { $held = $true }
    if (-not $held) { Log "Masaüstü güncellemesi: süren güncelleme 20 dk'da bitmedi; sonraya kaldı."; exit 0 }

    # Kapanan uygulamanın dosyaları bırakması birkaç saniye sürebilir.
    $result = "locked"
    for ($i = 0; $i -lt 10 -and $result -eq "locked"; $i++) {
        if ($i -gt 0) { Start-Sleep -Seconds 2 }
        $result = Complete-DesktopDeps $root $log
    }
    switch ($result) {
        "done" { Log "Masaüstü güncellemesi tamamlandı (electron $((Get-ElectronVersions $root).Installed))." }
        "locked" { Log "Masaüstü güncellemesi: uygulama hâlâ açık; bir sonraki kapanışta denenecek." }
        "failed" { Log "Masaüstü güncellemesi tamamlanamadı; eski sürüm yerinde, sonra yeniden denenecek." }
        "blocked" { Log "Masaüstü güncellemesi: Akıllı Uygulama Denetimi yeni electron'u engelliyor; eski sürüm yerinde, 24 sa sonra yeniden denenecek." }
    }
    if ($result -eq "failed") { exit 1 }
}
finally {
    if ($held) { $lock.ReleaseMutex() }
}
