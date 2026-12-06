# Canlı güncelleme: main'e giren yeni kodu terminalleri kapatmadan devreye alır.
# Koordinatör (apps/coordinator/src/live-update.ts) uygun anı bulunca bu betiği kendi süreç
# ağacının dışında başlatır (otomatik ya da arayüzdeki "Güncelle" düğmesiyle). -Web verilirse yeni
# arayüz önce, eski sürüm çalışırken diğer derleme klasörüne derlenir (web-build.ps1); derleme hata
# verirse hiçbir şey durdurulmaz, eski sürüm çalışmaya devam eder. Derleme geçerse koordinatör (ve web)
# durdurulur, etkin klasör değiştirilir, servisler yeniden açılır, sağlık ve ekip kontrolü beklenir.
# Terminal sunucusu ve Claude Code oturumları hiç kapanmaz. Bağımlılık değiştiyse kurulum ve derleme
# servisler durduktan sonra yapılır (çalışan süreçlerin kilitli dosyaları).
# Koordinatör ayağa kalkmazsa Onceki..Hedef arası geri alınır (git revert; geçmiş silinmez) ve eski
# derleme klasörüne dönülür.
#
# Elle: powershell -ExecutionPolicy Bypass -File scripts\live-update.ps1 -Onceki <c> -Hedef <c> [-Web] [-Bagimlilik]
# (elle çağrı kendini ayrık süreçte yeniden açıp hemen döner; ilerleme update.log'da)

param(
    [Alias('Onceki')][Parameter(Mandatory = $true)][string]$Previous,
    [Alias('Hedef')][Parameter(Mandatory = $true)][string]$Target,
    [switch]$Web,
    [Alias('Bagimlilik')][switch]$Dependencies,
    # Zaten çağıranın ağacı dışında (koordinatör ayriBaslat ile açar); verilmezse betik kendini öyle açar.
    [Alias('Ayrik')][switch]$Detached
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
$port = [int](Read-EnvValue "WEB_PORT" "4100")
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# Günlük adı: yeni ad varsa yeni, yalnız eski varsa eski (soğuk başlangıç taşımasına dek eski koordinatör eskisini okur), ikisi de yoksa yeni.
function Resolve-LogFile([string]$dir, [string]$newName, [string]$oldName) {
    $newPath = Join-Path $dir $newName
    $oldPath = Join-Path $dir $oldName
    if (-not (Test-Path $newPath) -and (Test-Path $oldPath)) { return $oldPath }
    return $newPath
}
$log = Resolve-LogFile $logDir "update.log" "guncelleme.log"
$pidFile = Join-Path $root "scripts\.calisan.pids"

function Log([string]$message) {
    # PID: üst üste koşan çağrıların satırları ayırt edilsin.
    # Günlüğü okuyan biri (ör. `tail -F`) dosyayı paylaşımsız tutabilir; yazma hatası betiği düşürmesin.
    # 2026-12-04 17:19: canlı güncelleme derlemeden sonra burada sessizce bitti, durum "suruyor"da kaldı.
    $line = "$(Get-Date -Format s) [canli $PID] $message"
    for ($i = 0; $i -lt 10; $i++) {
        try { $line | Add-Content -Path $log -Encoding UTF8 -ErrorAction Stop; return }
        catch { Start-Sleep -Milliseconds 300 }
    }
}

# Elle çalıştırma: betik kendini çağıranın süreç ağacı dışında yeniden açar ve hemen döner. 2026-10-29
# 22:37'de elle başlatılan betik servisleri yeniden açtıktan sonra sonuç yazamadan kayboldu (başlatan
# terminal/komut kapandı); kayıt "geri_alindi"da kaldı. Ayrık kopya başlatanın ömrüne bağlı değildir.
if (-not $Detached) {
    $own = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", $PSCommandPath,
        "-Onceki", $Previous, "-Hedef", $Target, "-Ayrik")
    if ($Web) { $own += "-Web" }
    if ($Dependencies) { $own += "-Bagimlilik" }
    & node (Join-Path $root "node_modules\tsx\dist\cli.mjs") (Get-ScriptPath "detached-start.mts" "ayri-baslat.mts") powershell.exe @own
    if ($LASTEXITCODE -ne 0) { Write-Host "Ayrık süreç başlatılamadı (çıkış $LASTEXITCODE)"; exit 1 }
    Log "Elle çağrı: güncelleme ayrık süreçte başlatıldı ($Previous -> $Target)"
    Write-Host "Güncelleme ayrık süreçte sürüyor; sonuç: $log"
    exit 0
}

function Record([string]$status, [string]$detail) {
    $commit = (git -C $root rev-parse --short HEAD 2>$null)
    if ($dbPath) {
        & node (Get-ScriptPath "record-update.mjs" "guncelleme-kaydet.mjs") $dbPath $status $commit $detail 2>&1 | Out-Null
    }
    Log "[$status] $commit $detail"
}

$services = @("coordinator")
if ($Web) { $services += "web" }

function Start-Services {
    $fresh = @()
    foreach ($svc in $services) {
        $svcLog = Join-Path $logDir "$svc-cikti.log"
        $p = Start-Process -FilePath "cmd.exe" `
            -ArgumentList @("/c", "npm run start:$svc >> `"$svcLog`" 2>&1") `
            -WorkingDirectory $root -WindowStyle Hidden -PassThru
        $fresh += "$svc=$($p.Id)"
        Log "$svc başlatıldı (PID $($p.Id))"
    }
    $old = if (Test-Path $pidFile) { @(Get-Content $pidFile | Where-Object { $_ }) } else { @() }
    ($old + $fresh) -join "`n" | Set-Content -Path $pidFile -Encoding ascii
}

function Stop-Services {
    & (Get-ScriptPath "stop.ps1" "durdur.ps1") -Yalniz $services | Out-Null
    Start-Sleep -Seconds 2
}

. (Get-ScriptPath "web-build.ps1" "web-derleme.ps1")
$oldDist = Get-WebActive $root
$newDist = Get-WebOther $oldDist

# Yeni sürüm etkin olmayan klasöre derlenir; etkin klasör (çalışan web) değişmez.
function Build-Web {
    Invoke-WebBuild $root $newDist (Join-Path $logDir "web-build.log")
}

# Yeni koordinatör ayakta mı: durdurmadan sonra yazılmış bir kalp atışı (web açık olmalı).
function Wait-Health([datetime]$later, [int]$seconds) {
    $deadline = (Get-Date).AddSeconds($seconds)
    $observation = "hiç denenmedi"
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        try {
            # Eski süreç kapanmadıysa kalp atışı ve sağlık ondan gelir (2026-10-10: güncelleme
            # "başarılı" görünüp eski sürümde kaldı): portu yeni süreç dinlemeli, web yeni başladıysa
            # bildirdiği commit hedefi içermeli.
            if (-not (Test-NewOwner ($port + 1) $later)) { $observation = "$($port + 1): $(Get-PortOwner ($port + 1))"; continue }
            if ($Web -and -not (Test-NewOwner $port $later)) { $observation = "${port}: $(Get-PortOwner $port)"; continue }
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/saglik" -TimeoutSec 5
            $observation = "saglik ok=$($h.ok) alive=$($h.coordinator.alive) atis=$($h.coordinator.heartbeatAt) commit=$($h.commit)"
            if ($h.ok -and $h.coordinator.alive -and $h.coordinator.heartbeatAt) {
                $beatAt = [datetime]::Parse($h.coordinator.heartbeatAt).ToUniversalTime()
                if ($beatAt -le $later) { continue }
                if ($Web) {
                    git -C $root merge-base --is-ancestor $Target "$($h.commit)" 2>$null
                    if ($LASTEXITCODE -ne 0) { continue }
                }
                return $true
            }
        }
        catch { $observation = "hata: $($_.Exception.Message)" }
    }
    # Geçemeyince neyin eksik kaldığı yazılır (22:15'teki geri almada bu bilgi yoktu).
    Log "Sağlık kontrolü $seconds sn'de geçmedi; ölçüt anı $($later.ToString('o')), son gözlem: $observation"
    return $false
}

function Get-PortOwner([int]$p) {
    $owner = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty OwningProcess
    if (-not $owner) { return "dinleyen yok" }
    $proc = Get-Process -Id $owner -ErrorAction SilentlyContinue
    return "PID $owner, başlangıç $(if ($proc) { $proc.StartTime.ToUniversalTime().ToString('o') } else { '?' })"
}

# Portu dinleyen süreç verilen andan sonra mı başladı.
function Test-NewOwner([int]$p, [datetime]$later) {
    $owner = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty OwningProcess
    if (-not $owner) { return $false }
    $proc = Get-Process -Id $owner -ErrorAction SilentlyContinue
    return [bool]($proc -and $proc.StartTime.ToUniversalTime() -gt $later)
}

# Tek seferde tek güncelleme (2026-10-29 22:12: elle başlatılan betik ile koordinatörün otomatik betiği
# üst üste koştu; biri ötekinin başlattığı servisleri durdurup yeniden açtı, ilkinin geri alması sağlam
# 66f36e5 koordinatörünü kapattı). İkinci çağrı birincinin bitmesini bekler ve hiçbir şey yapmadan
# çıkar: HEAD yine ilerideyse yeni koordinatör kendi güncellemesini başlatır. Kilit bu sürecin ömrü
# kadar tutulur (süreç ölürse "abandoned" olur, sıradaki onu devralır).
$lockName = "Local\WorkspaceCanliGuncelle-" + [BitConverter]::ToString(
    [Security.Cryptography.SHA1]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))
).Replace("-", "").Substring(0, 16)
$script:lock = New-Object System.Threading.Mutex($false, $lockName)
function Get-Lock([TimeSpan]$duration) {
    try { return $script:lock.WaitOne($duration) }
    catch [System.Threading.AbandonedMutexException] { return $true }
}
if (-not (Get-Lock ([TimeSpan]::Zero))) {
    Log "Başka bir canlı güncelleme sürüyor; bu çağrı ($Previous -> $Target) onun bitmesini bekliyor."
    $done = Get-Lock ([TimeSpan]::FromMinutes(20))
    Log "Önceki güncelleme $(if ($done) { 'bitti' } else { '20 dk içinde bitmedi' }); bu çağrı bir şey yapmadan çıktı."
    exit 0
}

$dirty = git -C $root status --porcelain --untracked-files=no
if ($dirty) {
    Record "basarisiz" "Ana checkout temiz değil; canlı güncelleme yapılmadı: $(($dirty | Select-Object -First 5) -join ', ')"
    exit 1
}

Start-Sleep -Seconds 2   # koordinatör kaydını bitirsin
Log "Canlı güncelleme: $Previous -> $Target (hizmetler: $($services -join ', '); bağımlılık: $Dependencies)"

# Eski sürüm çalışırken derle: hata verirse hiçbir şey durdurulmaz, geri alma yok.
if ($Web -and -not $Dependencies) {
    Record "suruyor" "Yeni sürüm derleniyor; eski sürüm çalışmaya devam ediyor."
    try { Build-Web }
    catch {
        Record "basarisiz" "Yeni sürüm derlenemedi; eski sürüm çalışmaya devam ediyor. $($_.Exception.Message)"
        exit 1
    }
    Log "Derleme tamam ($newDist); servisler değiştiriliyor"
}

# Güncellemeden önce kapalı olan terminaller: ekip kontrolü bunları güncellemenin hatası saymaz.
$teamPrevious = Resolve-LogFile $logDir "team-before.json" "ekip-oncesi.json"
try {
    Remove-Item $teamPrevious -ErrorAction SilentlyContinue   # eski anlık yanlışlıkla kullanılmasın
    $snapshot = & node (Join-Path $root "node_modules\tsx\dist\cli.mjs") (Get-ScriptPath "team-check.mts" "ekip-kontrol.mts") $port --anlik $teamPrevious 2>&1
    Log "$snapshot"
}
catch { Log "Güncelleme öncesi terminal durumu okunamadı: $($_.Exception.Message)" }

try {
    Stop-Services
    $stoppedTime = (Get-Date).ToUniversalTime()
    if ($Dependencies) {
        Log "Bağımlılıklar değişmiş; npm install"
        cmd.exe /c "npm install --no-audit --no-fund >> `"$log`" 2>&1"
        if ($LASTEXITCODE -ne 0) { throw "npm install başarısız" }
        if ($Web) { Build-Web }
    }
    if ($Web) { Set-WebActive $root $newDist }
    Start-Services
    if (-not (Wait-Health $stoppedTime 120)) { throw "Koordinatör sağlık kontrolünden geçmedi" }
    $team = & node (Join-Path $root "node_modules\tsx\dist\cli.mjs") (Get-ScriptPath "team-check.mts" "ekip-kontrol.mts") $port 90 --onceki $teamPrevious 2>&1
    Log "$team"
    if ($LASTEXITCODE -ne 0) { throw "Ekip kontrolü geçmedi: $team" }
    Record "basarili" "Yeni sürüm canlıda; terminaller açık kaldı"
}
catch {
    $reason = $_.Exception.Message
    Log "HATA: $reason — geri alınıyor"
    try { Stop-Services } catch { }
    # DB göçü geri dönüşü: yeni sürüm açılışta ad değiştiren göç uyguladıysa eski kod DB'yi okuyamaz.
    # Betik ve down SQL'leri revert onları silmeden önce kopyalanır, revert'ten sonra eski journal'la koşar.
    $downgradeCopy = Join-Path $logDir "db-downgrade"
    try {
        Remove-Item $downgradeCopy -Recurse -Force -ErrorAction SilentlyContinue
        New-Item -ItemType Directory -Force $downgradeCopy | Out-Null
        Copy-Item (Join-Path $root "scripts\db-downgrade.mjs") $downgradeCopy -ErrorAction Stop
        Copy-Item (Join-Path $root "packages\db\drizzle\down") (Join-Path $downgradeCopy "down") -Recurse -ErrorAction Stop
    }
    catch { $downgradeCopy = $null; Log "DB geri dönüş betiği kopyalanamadı: $($_.Exception.Message)" }
    $revertOk = $false
    git -C $root revert --no-edit --no-commit "$Previous..$Target" 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        git -C $root commit -q -m "Revert $($Previous.Substring(0,7))..$($Target.Substring(0,7)): live update failed ($reason)" 2>&1 | Out-Null
        $revertOk = ($LASTEXITCODE -eq 0)
    }
    if (-not $revertOk) {
        git -C $root revert --abort 2>&1 | Out-Null
        Log "Geri alma yapılamadı (çakışma)."
    }
    # Geri alınan kod .env'i yalnız system\.env'de arıyor olabilir (Mensyn Aşama 1 öncesi): yeni yerdeki
    # dosyanın bir kopyası eski yere konur. Yeni kod yeni yeri önce okuduğu için kopya zararsızdır.
    if ($revertOk) {
        $legacyEnv = Join-Path $root ".env"
        $configEnv = Resolve-EnvFile $root
        if (-not (Test-Path -LiteralPath $legacyEnv) -and (Test-Path -LiteralPath $configEnv)) {
            try { Copy-Item -LiteralPath $configEnv $legacyEnv; Log ".env eski yere kopyalandı (geri alınan kod için)." }
            catch { Log ".env eski yere kopyalanamadı: $($_.Exception.Message)" }
        }
    }
    if ($revertOk -and $downgradeCopy) {
        $down = & node (Join-Path $downgradeCopy "db-downgrade.mjs") --root $root --down (Join-Path $downgradeCopy "down") 2>&1
        Log "DB geri dönüşü (çıkış $LASTEXITCODE): $($down -join ' | ')"
    }
    try {
        if ($Dependencies) { cmd.exe /c "npm install --no-audit --no-fund >> `"$log`" 2>&1" }
        if ($Web) { Set-WebActive $root $oldDist }   # eski derleme olduğu gibi duruyor
        $stoppedTime = (Get-Date).ToUniversalTime()
        Start-Services
        if (-not (Wait-Health $stoppedTime 120)) { throw "sağlık kontrolü yine geçmedi" }
        if ($revertOk) {
            Record "geri_alindi" "Canlı güncelleme sağlık kontrolünden geçmedi ($reason); değişiklik geri alındı. Terminaller açık."
        } else {
            Record "basarisiz" "Canlı güncelleme başarısız ($reason); geri alınamadı, servisler yeniden açıldı."
        }
    }
    catch {
        Record "basarisiz" "Canlı güncelleme de geri alma da başarısız ($reason; $($_.Exception.Message)). Terminallerden müdahale gerekli."
        exit 1
    }
}
