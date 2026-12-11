# Mensyn çevrimdışı güncelleme (paketteki adı Guncelle.ps1; üretici: update-kit.mjs). GitHub gerekmez.
#
#   powershell -ExecutionPolicy Bypass -File Guncelle.ps1 [-Root <kurulum klasörü>] [-Bundle <mensyn.bundle>] [-Tag vX.Y.Z]
#
# Mensyn-Setup.exe ile yapılmış kullanıcı kurulumunda (<kök>\system → core\vX bağlantısı) paketteki imzalı
# etiketi core\repo.git'e alır (origin ayarı değişmez) ve kurulumun kendi güncelleme akışını başlatır
# (etkin sürümün scripts\core-update.mjs update): yeni sürüm eski sürüm çalışırken hazırlanır, veritabanı ve
# ayarların anlık kopyası alınır, bağlantı çevrilir, sağlık kontrolü geçmezse önceki sürüme dönülür.
# data\ (veritabanı, ayarlar, .env, geçmiş) ve projects\ olduğu yerde kalır.
# -Deneme <nokta>: core-update.mjs --simulate (yalnız deneme; prepare-fail | health | ...).
param(
    [string]$Root,
    [string]$Bundle,
    [string]$Tag,
    [string]$Deneme
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
# Çalışan bir Mensyn'den devralınan ayarlar bu kurulumun .env'ini ezmesin (setup.ps1 ile aynı önlem).
Get-ChildItem env: | Where-Object { $_.Name -match '^(WORKSPACE_|DB_PATH$|LOG_DIR$|WEB_PORT$)' } | ForEach-Object { Remove-Item "env:$($_.Name)" }

function Say([string]$t) { Write-Host "    $t" }
function Head([string]$t) { Write-Host ""; Write-Host "==> $t" -ForegroundColor Cyan }
function Good([string]$t) { Write-Host ""; Write-Host "    $t" -ForegroundColor Green }
function Stop-With([string]$t, [int]$code = 1) { Write-Host ""; Write-Host "    ! $t" -ForegroundColor Yellow; exit $code }

# Yerel git/node çağrısı: stderr hata sayılmasın (PowerShell 5.1), çıkış kodu döner.
function Invoke-Quiet([string]$exe, [string[]]$argv) {
    $old = $ErrorActionPreference; $ErrorActionPreference = "Continue"
    try { $out = & $exe @argv 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $old }
    return @{ code = $LASTEXITCODE; out = ($out -join "`n") }
}

# Sürüm sıralaması (core-version.mjs ile aynı: beta, aynı numaralı kararlı sürümden eskidir).
function Get-VersionKey([string]$v) {
    $m = [regex]::Match($v, '^v(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$')
    if (-not $m.Success) { return $null }
    $beta = if ($m.Groups[4].Success) { [int]$m.Groups[4].Value } else { 99999 }
    return "{0:D6}.{1:D6}.{2:D6}.{3:D6}" -f [int]$m.Groups[1].Value, [int]$m.Groups[2].Value, [int]$m.Groups[3].Value, $beta
}

Write-Host "Mensyn güncellemesi" -ForegroundColor Cyan

# 1) Kurulum ------------------------------------------------------------------------------------------
foreach ($c in @("git", "node")) {
    if (-not (Get-Command $c -ErrorAction SilentlyContinue)) { Stop-With "$c bulunamadı. Mensyn bu bilgisayarda kurulu mu?" }
}
if (-not $Root) {
    $reg = Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn" -ErrorAction SilentlyContinue
    $Root = if ($reg -and $reg.InstallLocation) { $reg.InstallLocation } else { "C:\Mensyn" }
}
$Root = $Root.TrimEnd('\')
$system = Join-Path $Root "system"
$repo = Join-Path $Root "core\repo.git"
$link = Get-Item -LiteralPath $system -Force -ErrorAction SilentlyContinue
if (-not $link -or -not ($link.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not (Test-Path -LiteralPath $repo)) {
    Stop-With "Mensyn kurulumu bulunamadı: $Root. Kurulum klasörünü verin: -Root <klasör>"
}
$activeDir = ($link.Target | Select-Object -First 1)
$active = Split-Path -Leaf $activeDir
Head "Kurulum: $Root"
Say "Kurulu sürüm: $active"

# 2) Paket --------------------------------------------------------------------------------------------
if (-not $Bundle) { $Bundle = Join-Path $PSScriptRoot "mensyn.bundle" }
if (-not (Test-Path -LiteralPath $Bundle)) { Stop-With "mensyn.bundle bulunamadı: $Bundle (Guncelle.ps1 ile aynı klasörde olmalı)" }
$Bundle = (Resolve-Path -LiteralPath $Bundle).Path
$v = Invoke-Quiet "git" @("-C", $repo, "bundle", "verify", "-q", $Bundle)
if ($v.code -ne 0) { Stop-With "Güncelleme paketi bozuk ya da eksik kopyalanmış (mensyn.bundle). Hiçbir şey değişmedi." }
if (-not $Tag) {
    $heads = Invoke-Quiet "git" @("bundle", "list-heads", $Bundle)
    $Tag = $heads.out -split "`n" | ForEach-Object { if ($_ -match 'refs/tags/(v\S+)$') { $Matches[1] } } |
        Where-Object { Get-VersionKey $_ } | Sort-Object { Get-VersionKey $_ } | Select-Object -Last 1
    if (-not $Tag) { Stop-With "Pakette sürüm etiketi yok. Hiçbir şey değişmedi." }
}
Say "Paketteki sürüm: $Tag"
$activeKey = Get-VersionKey $active
if ($activeKey -and (Get-VersionKey $Tag) -le $activeKey) {
    Good "Mensyn zaten güncel ($active). Hiçbir şey değişmedi."
    exit 0
}

# 3) Etiketi yalın klona al (origin'e dokunmadan) -----------------------------------------------------
$f = Invoke-Quiet "git" @("-C", $repo, "fetch", "-q", "--no-tags", $Bundle, "+refs/tags/${Tag}:refs/tags/${Tag}")
if ($f.code -ne 0) { Stop-With "Paketteki sürüm alınamadı: $($f.out). Hiçbir şey değişmedi." }
$origin = Invoke-Quiet "git" @("-C", $repo, "remote", "get-url", "origin")
Say "Güncelleme adresi değişmedi: $(if ($origin.code -eq 0) { $origin.out } else { '(yok)' })"

# 4) Kurulumun kendi güncelleme akışı (koordinatör gibi: etkin sürümün gerçek yolundan) -----------------
$script = Join-Path $activeDir "scripts\core-update.mjs"
if (-not (Test-Path -LiteralPath $script)) { Stop-With "Güncelleme betiği bulunamadı: $script" }
$envFile = Join-Path $Root "data\config\.env"
$logDir = Join-Path $Root "data\logs"
if (Test-Path -LiteralPath $envFile) {
    $m = Select-String -LiteralPath $envFile -Pattern '^\s*LOG_DIR\s*=\s*([^#]+)' | Select-Object -First 1
    if ($m) { $logDir = $m.Matches[0].Groups[1].Value.Trim() }
}
$updateLog = Join-Path $logDir "update.log"
$logStart = if (Test-Path -LiteralPath $updateLog) { (Get-Item -LiteralPath $updateLog).Length } else { 0 }

Head "Mensyn $active -> $Tag"
Say "Eski sürüm hazırlık bitene kadar çalışmaya devam eder. 5-15 dakika sürebilir; pencereyi kapatmayın."
$tmp = Join-Path ([IO.Path]::GetTempPath()) "mensyn-guncelle-$PID"
$null = New-Item -ItemType Directory -Force -Path $tmp
$argLine = "`"$script`" update --root `"$Root`" --to $Tag"
if ($Deneme) { $argLine += " --simulate $Deneme" }
$p = Start-Process -FilePath "node" -ArgumentList $argLine -WorkingDirectory $Root -NoNewWindow -PassThru `
    -RedirectStandardOutput (Join-Path $tmp "out.txt") -RedirectStandardError (Join-Path $tmp "err.txt")
$null = $p.Handle
$phases = [ordered]@{
    "preparing" = "Yeni sürüm hazırlanıyor (paketler indiriliyor, arayüz derleniyor)..."
    "snapshot" = "Veritabanı ve ayarların yedeği alındı."
    "stopping" = "Mensyn kısa süreliğine durduruluyor..."
    "switched" = "Yeni sürüme geçildi."
    "starting" = "Mensyn başlatılıyor..."
    "checking" = "Sağlık kontrolü..."
    "rolling-back" = "Sorun çıktı; önceki sürüme dönülüyor..."
}
$seen = @{}
$t0 = Get-Date
$lastTick = $t0
while ($true) {
    $exited = $p.HasExited
    if (Test-Path -LiteralPath $updateLog) {
        try {
            $fs = [IO.File]::Open($updateLog, 'Open', 'Read', 'ReadWrite')
            try {
                if ($fs.Length -gt $logStart) {
                    $null = $fs.Seek($logStart, 'Begin')
                    $text = (New-Object IO.StreamReader($fs, [Text.Encoding]::UTF8)).ReadToEnd()
                    foreach ($k in $phases.Keys) {
                        if (-not $seen[$k] -and $text -match "-> ${Tag}: $k") { $seen[$k] = $true; Say $phases[$k] }
                    }
                }
            } finally { $fs.Dispose() }
        } catch { }
    }
    if ($exited) { break }
    if (((Get-Date) - $lastTick).TotalSeconds -ge 60) {
        $lastTick = Get-Date
        Say ("  ... sürüyor ({0} dk)" -f [int]((Get-Date) - $t0).TotalMinutes)
    }
    Start-Sleep -Seconds 2
}
$raw = Get-Content -LiteralPath (Join-Path $tmp "out.txt") -Encoding UTF8 -ErrorAction SilentlyContinue
$err = (Get-Content -LiteralPath (Join-Path $tmp "err.txt") -Encoding UTF8 -ErrorAction SilentlyContinue) -join " "
Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
$json = $raw | Where-Object { $_ -match '^\s*\{' } | Select-Object -Last 1
$r = $null
if ($json) { try { $r = $json | ConvertFrom-Json } catch { } }
$why = if ($r -and $r.reason) { " ($($r.reason))" } else { "" }
$logHint = "Ayrıntı: $updateLog"

if (-not $r) { Stop-With "Güncelleme betiği beklenmedik şekilde bitti (kod $($p.ExitCode)): $err. $logHint" }
switch ($r.result) {
    "done" { Good "Mensyn $Tag kuruldu ve çalışıyor. Verileriniz ve ayarlarınız yerinde."; exit 0 }
    "up-to-date" { Good "Mensyn zaten güncel. Hiçbir şey değişmedi."; exit 0 }
    "rolled-back" { Stop-With "Yeni sürüm açılamadı$why; Mensyn otomatik olarak $active sürümüne döndü. Verileriniz yerinde. $logHint" 2 }
    "prepare-failed" { Stop-With "Yeni sürüm hazırlanamadı$why; $active sürümü değişmeden çalışıyor. İnternet bağlantısını denetleyip yeniden deneyin. $logHint" 2 }
    "rejected" { Stop-With "Paketteki sürüm doğrulanamadı$why; hiçbir şey değişmedi." 2 }
    "busy" { Stop-With "Şu anda başka bir güncelleme sürüyor; birkaç dakika sonra yeniden deneyin." 2 }
    default { Stop-With "Güncelleme bitmedi: $($r.result)$why. $logHint" 2 }
}
