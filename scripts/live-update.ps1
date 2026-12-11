# Canlı güncelleme: main'e giren yeni kodu terminalleri kapatmadan devreye alır.
# Koordinatör (apps/coordinator/src/live-update.ts) uygun anı bulunca bu betiği kendi süreç
# ağacının dışında başlatır (otomatik ya da arayüzdeki "Güncelle" düğmesiyle). -Web verilirse yeni
# arayüz önce, eski sürüm çalışırken diğer derleme klasörüne derlenir (web-build.ps1); derleme hata
# verirse hiçbir şey durdurulmaz, eski sürüm çalışmaya devam eder. Derleme geçerse koordinatör (ve web)
# durdurulur, etkin klasör değiştirilir, servisler yeniden açılır, sağlık ve ekip kontrolü beklenir.
# Terminal sunucusu ve Claude Code oturumları hiç kapanmaz. Bağımlılık değiştiyse kurulum ve derleme
# servisler durduktan sonra yapılır (çalışan süreçlerin kilitli dosyaları). Masaüstü uygulaması açıksa
# electron paketi kurulum dışında kalır ve ertelenir (deps-install.ps1); güncelleme bu yüzden düşmez.
# Koordinatör ayağa kalkmazsa önceki sürüm ayrı bir klasöre (<kök>\system-rollback, ayrık worktree;
# rollback-tree.ps1) açılır ve servisler oradan başlatılır. Ana checkout'a ve main'in geçmişine
# dokunulmaz (revert/reset yok): main Hedef'te temiz kalır, teslimler sürer. Geri dönen koordinatör ana
# checkout'u izlemeye devam eder; sonraki başarılı güncelleme geri alma klasörünü kaldırır.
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

. (Join-Path $PSScriptRoot "rollback-tree.ps1")
. (Join-Path $PSScriptRoot "deps-install.ps1")
# Arayüz geri alma klasöründen çalışıyorsa bu güncelleme onu da ana checkout'a geri taşır.
$activeRollback = Get-RollbackInfo $root
if ($activeRollback -and $activeRollback.web) { $Web = $true }

$services = @("coordinator")
if ($Web) { $services += "web" }

# Servisleri verilen klasördeki koddan başlatır (varsayılan ana checkout; geri almada system-rollback).
function Start-Services([string]$dir = $root) {
    $fresh = @()
    foreach ($svc in $services) {
        $svcLog = Join-Path $logDir "$svc-cikti.log"
        $p = Start-Process -FilePath "cmd.exe" `
            -ArgumentList @("/c", "npm run start:$svc >> `"$svcLog`" 2>&1") `
            -WorkingDirectory $dir -WindowStyle Hidden -PassThru
        $fresh += "$svc=$($p.Id)"
        Log "$svc başlatıldı (PID $($p.Id)$(if ($dir -ne $root) { "; $dir" }))"
    }
    $old = @(if (Test-Path $pidFile) { Get-Content $pidFile | Where-Object { $_ } })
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
# -AnyCommit: geri almada arayüz önceki sürümü bildirir; hedef commit aranmaz.
function Wait-Health([datetime]$later, [int]$seconds, [switch]$AnyCommit) {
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
                if ($Web -and -not $AnyCommit) {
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
$lockName = Get-UpdateLockName $root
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
        # Masaüstü uygulaması açıksa electron dosyaları kilitlidir: o paket ertelenir, güncelleme sürer.
        $deps = Invoke-DepsInstall $root $log
        if ($deps.Deferred) { Log "Masaüstü paketi ertelendi ($($deps.Detail)); servis bağımlılıkları kuruldu." }
        if ($Web) { Build-Web }
    }
    if ($Web) { Set-WebActive $root $newDist }
    Start-Services
    if (-not (Wait-Health $stoppedTime 120)) { throw "Koordinatör sağlık kontrolünden geçmedi" }
    $team = & node (Join-Path $root "node_modules\tsx\dist\cli.mjs") (Get-ScriptPath "team-check.mts" "ekip-kontrol.mts") $port 180 --onceki $teamPrevious 2>&1
    Log "$team"
    if ($LASTEXITCODE -ne 0) { throw "Ekip kontrolü geçmedi: $team" }
    # Ertelenmiş masaüstü adımı: uygulama kapalıysa şimdi tamamlanır, açıksa kapanınca (desktop-deps.ps1).
    $desktop = "none"
    try { $desktop = Complete-DesktopDeps $root $log } catch { $desktop = "failed"; Log "Masaüstü adımı: $($_.Exception.Message)" }
    if ($desktop -eq "done") { Log "Ertelenmiş masaüstü güncellemesi tamamlandı." }
    if ($desktop -eq "blocked") { Log "Masaüstü adımı: Akıllı Uygulama Denetimi yeni electron'u engelledi; eski sürüm yerinde." }
    if ($desktop -eq "locked" -or $desktop -eq "failed" -or $desktop -eq "blocked") {
        Record "basarili" "Yeni sürüm canlıda; terminaller açık kaldı. $DesktopDeferredNote"
    }
    else { Record "basarili" "Yeni sürüm canlıda; terminaller açık kaldı" }
    # Önceki başarısızlıktan kalan geri alma klasörü artık kullanılmıyor (servisleri yukarıda durduruldu).
    if (Test-Path -LiteralPath (Get-RollbackDir $root)) {
        if (Remove-RollbackTree $root) { Log "Geri alma klasörü kaldırıldı." }
        else { Log "Geri alma klasörü kaldırılamadı: $(Get-RollbackDir $root)" }
    }
}
catch {
    $reason = "$($_.Exception.Message)"
    Log "HATA: $reason — önceki sürüme dönülüyor (ana checkout'a dokunulmaz)"
    try { Stop-Services } catch { }

    # Önceki sürümü ayrı klasörde hazırla. Burada hata olursa yeni sürüm yeniden açılır (aşağıda).
    $rollbackDir = $null
    try {
        $tree = New-RollbackTree $root $Previous
        Log "Geri alma klasörü: $($tree.Dir) ($(if ($tree.Reused) { 'hazırdı' } else { 'yeni açıldı' }))"
        Initialize-RollbackTree $tree.Dir ([bool]$Web) $log (Join-Path $logDir "web-build-rollback.log")
        # DB göçü geri dönüşü: yeni sürüm açılışta göç uyguladıysa eski kod DB'yi okuyamaz. Betik ve down
        # SQL'leri yeni koddan (ana checkout), göç günlüğü geri dönülen koddan okunur.
        try {
            $down = & node (Join-Path $root "scripts\db-downgrade.mjs") --root $root `
                --journal (Join-Path $tree.Dir "packages\db\drizzle\meta\_journal.json") `
                --down (Join-Path $root "packages\db\drizzle\down") 2>&1 | ForEach-Object { "$_" }
            Log "DB geri dönüşü (çıkış $LASTEXITCODE): $($down -join ' | ')"
        }
        catch { Log "DB geri dönüşü çalıştırılamadı: $($_.Exception.Message)" }
        Set-RollbackInfo $root $Previous $Target $reason ([bool]$Web)
        $rollbackDir = $tree.Dir
    }
    catch { Log "Önceki sürüm hazırlanamadı: $($_.Exception.Message)" }

    # Önce önceki sürüm (geri alma klasörü), olmazsa yeni sürüm (ana checkout): servisler kapalı kalmasın.
    $startedFrom = $null
    foreach ($dir in @($rollbackDir, $root)) {
        if (-not $dir) { continue }
        try {
            try { Stop-Services } catch { }
            if ($dir -eq $root -and $rollbackDir) {
                [void](Remove-RollbackTree $root)
                if ($Web -and (Test-Path (Join-Path $root "apps\web\$newDist\BUILD_ID"))) { Set-WebActive $root $newDist }
            }
            elseif ($dir -ne $root -and $Web) { Set-WebActive $root $oldDist }   # ana checkout'un eski derlemesi duruyor
            $stoppedTime = (Get-Date).ToUniversalTime()
            Start-Services $dir
            if (Wait-Health $stoppedTime 180 -AnyCommit) { $startedFrom = $dir; break }
            Log "Servisler $dir klasöründen sağlık kontrolünü geçmedi."
        }
        catch { Log "Servisler $dir klasöründen başlatılamadı: $($_.Exception.Message)" }
    }
    if ($startedFrom -and $startedFrom -ne $root) {
        Record "geri_alindi" "Canlı güncelleme sağlık kontrolünden geçmedi ($reason); önceki sürüm ($($Previous.Substring(0,7))) çalışıyor, main değişmedi. Terminaller açık."
    }
    elseif ($startedFrom) {
        Record "basarisiz" "Canlı güncelleme başarısız ($reason); önceki sürüm hazırlanamadı, yeni sürüm yeniden açıldı."
    }
    else {
        Record "basarisiz" "Canlı güncelleme de geri alma da başarısız ($reason). Servisler kapalı; terminallerden müdahale gerekli."
        exit 1
    }
}
