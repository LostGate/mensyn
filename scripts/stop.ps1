# start.ps1 ile açılan servisleri (pencere + altındaki tüm node süreçleri) ve terminal sunucusunu
# (ekip terminalleri) kapatır.
#
#   stop.ps1                       # hepsi (terminaller dahil)
#   stop.ps1 -TerminallerKalsin    # koordinatör ve web; terminal sunucusu ve Claude Code oturumları sürer
#   stop.ps1 -Yalniz coordinator   # yalnızca adı verilen servisler (live-update.ps1)
param(
    [Alias('Yalniz')][string[]]$Only,
    [Alias('TerminallerKalsin')][switch]$KeepTerminals
)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $root "scripts\.calisan.pids"

function Stop-ProcessTree {
    param([int]$ProcessId)
    # Önce torunlar, sonra çocuklar, en son kök; böylece yetim süreç kalmaz. Çocuk yalnız üstünden
    # sonra doğduysa sayılır: ParentProcessId, PID'i yeniden kullanılmış ölü bir üste işaret edebilir.
    $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
    if ($parent) {
        Get-CimInstance Win32_Process -Filter "ParentProcessId = $ProcessId" -ErrorAction SilentlyContinue |
            Where-Object { $_.CreationDate -ge $parent.CreationDate } | ForEach-Object {
                Stop-ProcessTree -ProcessId $_.ProcessId
            }
    }
    Stop-Process -Id $ProcessId -Force -ErrorAction SilentlyContinue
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

if (Test-Path $pidFile) {
    # Kayıt yazıldıktan sonra başlamış bir süreç bizim değildir (yeniden başlatma veya çökme sonrası
    # aynı PID başka bir programa verilmiş olabilir); ona dokunulmaz.
    $recordedAt = (Get-Item $pidFile).LastWriteTime.AddSeconds(5)
    $remaining = @()
    foreach ($line in Get-Content $pidFile) {
        $parts = $line -split "="
        if ($parts.Count -ne 2) { continue }
        $name = $parts[0]; $procId = [int]$parts[1]
        if ($Only -and ($Only -notcontains $name)) { $remaining += $line; continue }
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($proc -and $proc.StartTime -gt $recordedAt) {
            Write-Host "$name kapalı; PID $procId artık başka bir sürece ait, dokunulmadı"
        } elseif ($proc) {
            Stop-ProcessTree -ProcessId $procId
            Write-Host "$name durduruldu (PID $procId)"
        } else {
            Write-Host "$name zaten kapalı (PID $procId)"
        }
    }
    if ($remaining.Count) { $remaining -join "`n" | Set-Content -Path $pidFile -Encoding ascii }
    else { Remove-Item $pidFile -Force }
} else {
    Write-Host "Çalışan kayıt yok ($pidFile)."
}

# Kayıttaki PID çoğu zaman kısa ömürlü bir cmd sarmalayıcısıdır; o çıkınca asıl servis (node) kayıttan
# kopuk çalışmaya devam eder ve yeni sürüm portu alamaz (2026-10-10: canlı güncelleme "başarılı"
# dedi ama eski web/koordinatör çalışıyordu). Bu yüzden servisin portunu dinleyen süreç de bulunur;
# komut satırı bu deponun yolunu taşıyorsa üstündeki cmd/node zinciriyle birlikte kapatılır.
$webPort = [int](Read-EnvValue "WEB_PORT" "4100")
$servicePorts = @{ web = $webPort; coordinator = $webPort + 1 }
$rootPrefix = ($root.TrimEnd("\") + "\").ToLowerInvariant()

function Test-OurProcess($p) {
    $command = "$($p.CommandLine)".Replace("/", "\").ToLowerInvariant()
    return $command.Contains($rootPrefix)
}

function Stop-PortOwner([string]$name, [int]$port) {
    for ($attempt = 0; $attempt -lt 15; $attempt++) {
        $owners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
                Select-Object -ExpandProperty OwningProcess -Unique)
        if (-not $owners.Count) { return }
        foreach ($owner in $owners) {
            $p = Get-CimInstance Win32_Process -Filter "ProcessId = $owner" -ErrorAction SilentlyContinue
            if (-not $p) { continue }
            if (-not (Test-OurProcess $p)) {
                Write-Host "$name portu ($port) başka bir programda (PID $owner, $($p.Name)); dokunulmadı"
                return
            }
            # Sarmalayıcı zincirinin tepesine çık (cmd/node); powershell, explorer vb. de durulur.
            $peak = $p
            while ($true) {
                $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($peak.ParentProcessId)" -ErrorAction SilentlyContinue
                if (-not $parent -or @("cmd.exe", "node.exe") -notcontains $parent.Name.ToLowerInvariant()) { break }
                $peak = $parent
            }
            Stop-ProcessTree -ProcessId $peak.ProcessId
            Write-Host "$name kayıt dışı çalışıyordu; port $port sahibi kapatıldı (PID $owner, kök $($peak.ProcessId))"
        }
        Start-Sleep -Seconds 1
    }
    Write-Host "$name portu ($port) hâlâ dolu"
}

foreach ($svc in @("coordinator", "web")) {
    if ($Only -and ($Only -notcontains $svc)) { continue }
    Stop-PortOwner $svc $servicePorts[$svc]
}

# Terminal sunucusu: koordinatörün ağacı dışında çalışır; bilgi dosyası data\team altında (eski düzende
# veri\ekip; ilk dil geçişinden sonra eski yol aranınca terminaller kapanmıyordu).
if ($Only -or $KeepTerminals) { exit 0 }
$dbPath = Read-EnvValue "DB_PATH" ""
if (-not $dbPath) { exit 0 }
$dataFolder = Split-Path -Parent $dbPath
# Yeni ad önce, sonra eski ad; team\ ve eski ekip\ klasöründe aranır.
$infoFile = $null
foreach ($candidate in @("team\terminal-server.json", "team\terminal-sunucusu.json", "ekip\terminal-server.json", "ekip\terminal-sunucusu.json")) {
    $path = Join-Path $dataFolder $candidate
    if (Test-Path $path) { $infoFile = $path; break }
}
if (-not $infoFile) { exit 0 }
try {
    $info = Get-Content $infoFile -Raw -Encoding UTF8 | ConvertFrom-Json
    $proc = Get-Process -Id ([int]$info.pid) -ErrorAction SilentlyContinue
    $opening = [datetime]::Parse($info.baslangic).ToLocalTime().AddSeconds(30)
    if ($proc -and $proc.ProcessName -eq "node" -and $proc.StartTime -lt $opening) {
        Stop-ProcessTree -ProcessId $proc.Id
        Write-Host "terminaller durduruldu (PID $($proc.Id))"
    } else {
        Write-Host "terminaller zaten kapalı"
    }
    Remove-Item $infoFile -Force -ErrorAction SilentlyContinue
}
catch {
    Write-Host "terminal sunucusu bilgisi okunamadı: $($_.Exception.Message)"
}
