# Geri alma ağacı: başarısız canlı güncellemede önceki sürüm, ana checkout'a ve main'in geçmişine
# dokunmadan ayrı bir klasöre (<kök>\system-rollback; ayrık git worktree) açılır ve servisler oradan
# başlatılır. 2026-12-09: eski yol ana checkout'ta `git revert` dizisi başlatıyordu; çakışmada yarıda
# kaldı, main kirlendi ve tüm teslimler durdu. Bu dosyada revert/reset/checkout yoktur.
# live-update.ps1 ve update.ps1 tarafından dot-source edilir; işlevler testte de (rollback-tree.test.ts) çağrılır.

# Git'i çıkış koduyla çalıştırır. PowerShell 5.1'de `2>&1` + ErrorActionPreference=Stop, git'in stderr'e
# yazdığı ilk satırda betiği düşürür (2026-12-09: geri alma tam burada öldü, servisler kapalı kaldı).
function Invoke-GitQuiet([string]$dir, [string[]]$gitArgs) {
    $old = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $out = & git -C $dir @gitArgs 2>&1 | ForEach-Object { "$_" }
        return [pscustomobject]@{ Code = $LASTEXITCODE; Output = (@($out) -join " | ") }
    }
    finally { $ErrorActionPreference = $old }
}

function Get-RollbackDir([string]$root) {
    return (Join-Path (Split-Path -Parent $root) "system-rollback")
}

function Get-RollbackMarker([string]$dir) {
    return (Join-Path $dir "rollback.json")
}

# Etkin geri alma kaydı (yoksa ya da okunamıyorsa $null).
function Get-RollbackInfo([string]$root) {
    $marker = Get-RollbackMarker (Get-RollbackDir $root)
    if (-not (Test-Path -LiteralPath $marker)) { return $null }
    try { return (Get-Content -LiteralPath $marker -Raw -Encoding UTF8 | ConvertFrom-Json) }
    catch { return $null }
}

# Geri alma ağacını kaldırır (servisleri durdurulmuş olmalı). Hata fırlatmaz; kaldıysa $false.
function Remove-RollbackTree([string]$root) {
    $dir = Get-RollbackDir $root
    if (Test-Path -LiteralPath $dir) {
        [void](Invoke-GitQuiet $root @("worktree", "remove", "--force", $dir))
        if (Test-Path -LiteralPath $dir) {
            try { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction Stop } catch { }
        }
    }
    [void](Invoke-GitQuiet $root @("worktree", "prune"))
    return (-not (Test-Path -LiteralPath $dir))
}

# Önceki commit'i ayrık worktree olarak açar. Ağaç zaten o commit'teyse olduğu gibi kullanılır
# (üst üste ikinci başarısızlık: kurulum ve derleme yinelenmez). Dönen: @{ Dir; Reused }.
# Ana checkout'un dalı, HEAD'i, dizini ve çalışma ağacı değişmez.
function New-RollbackTree([string]$root, [string]$previous) {
    $dir = Get-RollbackDir $root
    if (Test-Path -LiteralPath (Join-Path $dir ".git")) {
        $head = Invoke-GitQuiet $dir @("rev-parse", "HEAD")
        if ($head.Code -eq 0 -and $head.Output.Trim() -eq $previous) {
            return [pscustomobject]@{ Dir = $dir; Reused = $true }
        }
    }
    if (-not (Remove-RollbackTree $root)) { throw "eski geri alma klasörü kaldırılamadı: $dir" }
    $add = Invoke-GitQuiet $root @("worktree", "add", "--detach", $dir, $previous)
    if ($add.Code -ne 0) { throw "geri alma klasörü açılamadı: $($add.Output)" }
    return [pscustomobject]@{ Dir = $dir; Reused = $false }
}

# Kaydı yazar: geri dönen koordinatör bunu okur (rollback-state.ts), ana checkout'u izler ve
# başarısızlık nedenini koordinatöre bildirir.
function Set-RollbackInfo([string]$root, [string]$previous, [string]$target, [string]$reason, [bool]$web) {
    $info = [ordered]@{
        previous = $previous
        target   = $target
        reason   = $reason
        main     = $root
        web      = $web
        time     = (Get-Date).ToUniversalTime().ToString("o")
    }
    $json = $info | ConvertTo-Json -Compress
    # BOM'suz UTF-8: Node JSON.parse BOM'da hata verir.
    [System.IO.File]::WriteAllText((Get-RollbackMarker (Get-RollbackDir $root)), $json, (New-Object System.Text.UTF8Encoding($false)))
}

# Ağaçta bağımlılık kurar ve (istenirse) arayüzü derler; hata verirse fırlatır.
function Initialize-RollbackTree([string]$dir, [bool]$web, [string]$installLog, [string]$buildLog) {
    Push-Location $dir
    try {
        if (-not (Test-Path -LiteralPath (Join-Path $dir "node_modules\tsx\dist\cli.mjs"))) {
            cmd.exe /c "npm install --prefer-offline --no-audit --no-fund >> `"$installLog`" 2>&1"
            if ($LASTEXITCODE -ne 0) { throw "geri alma klasöründe npm install başarısız" }
        }
        if ($web -and -not (Test-Path -LiteralPath (Join-Path $dir "apps\web\.next\BUILD_ID"))) {
            $previousDist = $env:NEXT_DIST_DIR
            $env:NEXT_DIST_DIR = ".next"
            try {
                cmd.exe /c "npm run build:web > `"$buildLog`" 2>&1"
                if ($LASTEXITCODE -ne 0) { throw "geri alma klasöründe web derlemesi başarısız; ayrıntı: $buildLog" }
            }
            finally { $env:NEXT_DIST_DIR = $previousDist }
            Set-Content -Path (Join-Path $dir "apps\web\.next-aktif") -Value ".next" -Encoding ascii -NoNewline
        }
    }
    finally { Pop-Location }
}

# Servisleri verilen klasördeki koddan başlatır; PID'ler ana checkout'un dosyasına eklenir (stop.ps1
# onları oradan bulur). Dönen: "servis=PID" satırları.
function Start-ServicesFrom([string]$root, [string]$dir, [string[]]$services, [string]$logDir) {
    $fresh = @()
    foreach ($svc in $services) {
        $svcLog = Join-Path $logDir "$svc-cikti.log"
        $p = Start-Process -FilePath "cmd.exe" `
            -ArgumentList @("/c", "npm run start:$svc >> `"$svcLog`" 2>&1") `
            -WorkingDirectory $dir -WindowStyle Hidden -PassThru
        $fresh += "$svc=$($p.Id)"
    }
    $pidFile = Join-Path $root "scripts\.calisan.pids"
    $old = @(if (Test-Path $pidFile) { Get-Content $pidFile | Where-Object { $_ } })
    ($old + $fresh) -join "`n" | Set-Content -Path $pidFile -Encoding ascii
    return $fresh
}

# Koordinatör verilen andan sonra kalp atışı yazdı mı (arayüz üzerinden); süre dolarsa $false.
function Wait-ServicesHealthy([int]$port, [datetime]$since, [int]$seconds) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 2
        try {
            $h = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/saglik" -TimeoutSec 5
            if ($h.ok -and $h.coordinator.alive -and $h.coordinator.heartbeatAt -and
                [datetime]::Parse($h.coordinator.heartbeatAt).ToUniversalTime() -gt $since) { return $true }
        }
        catch { }
    }
    return $false
}
