# Workspace'in kendi güncellemesi ve otomatik geri alma (PLAN bölüm 10).
# Koordinatör, Workspace deposuna yapılan onaylı bir birleştirmeden sonra bu betiği bağımsız bir
# süreç olarak başlatır. Betik servisleri durdurur, yeni sürümü derleyip başlatır ve sağlık
# kontrolünü bekler. Geçemezse birleştirme geri alınır (git revert; geçmiş silinmez) ve önceki
# sürüm başlatılır. Her durumda sonuç arayüze bildirilir.
#
# Elle kullanım (gerekirse): powershell -ExecutionPolicy Bypass -File scripts\update.ps1 -Onceki <commit>
# -SaglikHatasiBenzet: geri alma yolunu denemek için sağlık hatasını taklit eder.

param(
    [Alias('Onceki')][Parameter(Mandatory = $true)][string]$Previous,
    [Alias('SaglikHatasiBenzet')][switch]$SimulateHealthError
)

$ErrorActionPreference = "Stop"

# Güncelleme sürerken sistem uyumasın: koordinatör durunca onun uyku engeli de kalkar ve Windows
# boşta uykusu güncellemeyi yarıda bırakır (2026-10-10 02:15: durdurmadan 30 sn sonra uyku, servisler
# sabaha kadar kapalı kaldı). Engel bu sürecin ömrüyle sınırlı; betik bitince kendiliğinden kalkar.
Add-Type -Namespace WorkspacePower -Name Native -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
public static extern uint SetThreadExecutionState(uint esFlags);
'@ -ErrorAction SilentlyContinue
[void][WorkspacePower.Native]::SetThreadExecutionState([uint32]2147483648 -bor [uint32]1)  # CONTINUOUS | SYSTEM_REQUIRED
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot

# Yardımcı betik yolu: yeni ad yoksa eski ad (geri alma 2026-12-04 ad değişikliğinden önceye dönerse
# yeni adlar silinir; eski adlar iki sürümde de var). Eski parametre adları iki tarafta da geçerli.
function Get-ScriptPath([string]$name, [string]$oldName) {
    $p = Join-Path $PSScriptRoot $name
    if (Test-Path -LiteralPath $p) { return $p }
    return (Join-Path $PSScriptRoot $oldName)
}
Set-Location $root

# PATH sadeleştirme (start.ps1 ile aynı): uzun PATH'te cmd.exe npm/next'i bulamıyor.
$seen = @{}
$env:Path = (($env:Path -split ";") | Where-Object {
        $k = $_.Trim().Replace("/", "\").TrimEnd("\").ToLowerInvariant()
        $k -and -not $seen.ContainsKey($k) -and ($seen[$k] = $true)
    }) -join ";"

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

$logDir = Read-EnvValue "LOG_DIR" (Join-Path $root "logs")
$dbPath = Read-EnvValue "DB_PATH" ""
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# Günlük adı: yeni ad varsa yeni, yalnız eski varsa eski (soğuk başlangıç taşımasına dek eski koordinatör eskisini okur), ikisi de yoksa yeni.
function Resolve-LogFile([string]$dir, [string]$newName, [string]$oldName) {
    $newPath = Join-Path $dir $newName
    $oldPath = Join-Path $dir $oldName
    if (-not (Test-Path $newPath) -and (Test-Path $oldPath)) { return $oldPath }
    return $newPath
}
$log = Resolve-LogFile $logDir "update.log" "guncelleme.log"

function Log([string]$message) {
    # Günlüğü okuyan biri (ör. `tail -F`) dosyayı paylaşımsız tutabilir; yazma hatası betiği düşürmesin.
    # 2026-12-04 17:19: canlı güncelleme derlemeden sonra burada sessizce bitti, durum "suruyor"da kaldı.
    $line = "$(Get-Date -Format s) $message"
    for ($i = 0; $i -lt 10; $i++) {
        try { $line | Add-Content -Path $log -Encoding UTF8 -ErrorAction Stop; return }
        catch { Start-Sleep -Milliseconds 300 }
    }
}

function Record([string]$status, [string]$detail) {
    $commit = (git -C $root rev-parse --short HEAD 2>$null)
    if ($dbPath) {
        & node (Get-ScriptPath "record-update.mjs" "guncelleme-kaydet.mjs") $dbPath $status $commit $detail 2>&1 | Out-Null
    }
    Log "[$status] $commit $detail"
}

function Test-DepsChanged([string]$from, [string]$to) {
    $changed = git -C $root diff --name-only $from $to
    return [bool]($changed | Where-Object { $_ -match "(^|/)package(-lock)?\.json$" })
}

# Ana checkout her zaman temiz main olmalı (ajanlar kendi worktree'lerinde çalışır, `calisma teslim`
# ile birleştirir). İzlenen dosyalarda değişiklik varsa yarım bir iş canlıya girebilir: dur.
$dirty = git -C $root status --porcelain --untracked-files=no
if ($dirty) {
    Record "basarisiz" "Ana checkout temiz değil; güncelleme yapılmadı: $(($dirty | Select-Object -First 5) -join ', ')"
    exit 1
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$safeTag = "calisan-$stamp"
$head = (git -C $root rev-parse HEAD).Trim()

Start-Sleep -Seconds 3   # koordinatör işini bitirsin
Log "Güncelleme başlıyor: $Previous -> $head"
git -C $root tag $safeTag $Previous
Record "suruyor" "Sistem güncelleniyor (önceki sürüm $safeTag olarak etiketlendi)"

# Güncellemeden önce kapalı olan terminaller: ekip kontrolü bunları güncellemenin hatası saymaz.
$webPort = Read-EnvValue "WEB_PORT" "4100"
$teamPrevious = Resolve-LogFile $logDir "team-before.json" "ekip-oncesi.json"
try {
    Remove-Item $teamPrevious -ErrorAction SilentlyContinue   # eski anlık yanlışlıkla kullanılmasın
    $snapshot = & node (Join-Path $root "node_modules\tsx\dist\cli.mjs") (Get-ScriptPath "team-check.mts" "ekip-kontrol.mts") $webPort --anlik $teamPrevious 2>&1
    Log "$snapshot"
}
catch { Log "Güncelleme öncesi terminal durumu okunamadı: $($_.Exception.Message)" }

try {
    & (Get-ScriptPath "stop.ps1" "durdur.ps1") -TerminallerKalsin | Out-Null
    Start-Sleep -Seconds 2
    if (Test-DepsChanged $Previous $head) {
        Log "Bağımlılıklar değişmiş; npm install"
        cmd.exe /c "npm install --no-audit --no-fund >> `"$log`" 2>&1"
        if ($LASTEXITCODE -ne 0) { throw "npm install başarısız" }
    }
    if ($SimulateHealthError) { throw "Sağlık hatası benzetimi (deneme)" }
    & (Get-ScriptPath "start.ps1" "baslat.ps1") -Sessiz -Derle
    # Ekip kontrolü: her terminal ve koordinatör sohbeti bağlanıyor mu (ör. yeni rolün yolu açık mı).
    $team = & node (Join-Path $root "node_modules\tsx\dist\cli.mjs") (Get-ScriptPath "team-check.mts" "ekip-kontrol.mts") $webPort 90 --onceki $teamPrevious 2>&1
    Log "$team"
    if ($LASTEXITCODE -ne 0) { throw "Ekip kontrolü geçmedi: $team" }
    Record "basarili" "Güncelleme uygulandı; sağlık ve ekip kontrolü geçti"
}
catch {
    $reason = $_.Exception.Message
    Log "HATA: $reason — geri alınıyor"
    try { & (Get-ScriptPath "stop.ps1" "durdur.ps1") -TerminallerKalsin | Out-Null } catch { }

    $firstParent = (git -C $root rev-parse "HEAD^1" 2>$null)
    if ($firstParent -and $firstParent.Trim() -eq (git -C $root rev-parse $Previous).Trim()) {
        # Birleştirme commit'i: geri al, ana dal çalışır kalsın, geçmiş korunsun.
        git -C $root revert --no-edit -m 1 HEAD | Out-Null
        Log "Birleştirme geri alındı (git revert)."
        # Uzak depoya gönderilmez (Mensyn Aşama 1, 2026-12-06): dışarı giden her şey kullanıcının onayıyla olur.
    }
    else {
        git -C $root checkout --detach $safeTag | Out-Null
        Log "Önceki sürüme geçildi (ayrık HEAD: $safeTag). Ana dal elle düzeltilmeli."
    }
    if (Test-DepsChanged $head "HEAD") {
        cmd.exe /c "npm install --no-audit --no-fund >> `"$log`" 2>&1"
    }
    try {
        & (Get-ScriptPath "start.ps1" "baslat.ps1") -Sessiz -Derle
        Record "geri_alindi" "Güncelleme sağlık kontrolünden geçmedi ($reason); önceki sürüme dönüldü."
    }
    catch {
        Record "basarisiz" "Güncelleme de geri alma da başarısız ($reason; $($_.Exception.Message)). Claude Code ile müdahale gerekli."
        exit 1
    }
}
