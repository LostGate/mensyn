# Bağımlılık kurulumu (canlı güncelleme, update.ps1, start.ps1 ve desktop-deps.ps1 dot-source eder).
# 2026-12-10: electron sürümü değişen güncelleme, masaüstü uygulaması açıkken npm install'da EBUSY ile
# düştü (node_modules\electron\dist dosyaları çalışan uygulamada kilitli) ve tüm güncelleme geri alındı.
# Kural: masaüstü uygulaması kilit tutuyorsa onun paketi (apps/desktop → electron) kurulum dışında
# bırakılır, servislerin bağımlılıkları kurulur, masaüstü adımı bir kayıtla ertelenir. Uygulama
# kapanınca (main.cjs → desktop-deps.ps1) ya da soğuk başlangıçta (start.ps1) tamamlanır.
# Açık pencereye dokunulmaz: süreç kapatma, öne getirme yok.
# 2026-12-11: Akıllı Uygulama Denetimi (Smart App Control) açık makinede imzasız Electron 44.12.2
# engellendi (44.4.5 bulut itibarıyla geçiyordu) ve uygulama hiç açılmadı. SAC açıkken yeni ikili
# kurulunca gizli bir açılış denemesi yapılır; engellenirse eski ikili geri konur, 24 sa denenmez.

$script:DesktopWorkspace = "apps/desktop"
# Güncelleme kaydına eklenen not; arayüz "(masaustu-ertelendi)" işaretinden tanır (update-status.ts).
$DesktopDeferredNote = "Masaüstü uygulaması kapatılıp açılınca güncellenecek (masaustu-ertelendi)."

function Get-DesktopPendingFile([string]$root) {
    return (Join-Path $root "scripts\.desktop-pending.json")
}

# Ertelenmiş masaüstü adımının kaydı (yoksa ya da okunamıyorsa $null).
function Get-DesktopPending([string]$root) {
    $file = Get-DesktopPendingFile $root
    if (-not (Test-Path -LiteralPath $file)) { return $null }
    try { return (Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json) }
    catch { return [pscustomobject]@{ reason = "kayıt okunamadı"; log = "" } }
}

function Set-DesktopPending([string]$root, [string]$reason, [string]$log, [string]$sacBlocked = "") {
    $info = [ordered]@{ reason = $reason; log = $log; time = (Get-Date).ToUniversalTime().ToString("o") }
    if ($sacBlocked) { $info.sacBlocked = $sacBlocked }
    # BOM'suz UTF-8: main.cjs JSON.parse ile okur.
    [System.IO.File]::WriteAllText((Get-DesktopPendingFile $root), ($info | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
}

# Akıllı Uygulama Denetimi durumu: 0 kapalı, 1 açık (engeller), 2 değerlendirme; okunamazsa 0.
function Get-SmartAppControlState {
    try {
        $v = Get-ItemPropertyValue -Path "HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy" -Name "VerifiedAndReputablePolicyState" -ErrorAction Stop
        return [int]$v
    }
    catch { return 0 }
}

# Kurulu electron.exe bu makinede açılabiliyor mu: pencere açmadan Node kipinde çalışıp çıkar.
# SAC engellerse süreç hiç başlamaz (Process.Start hata verir) ya da sıfır dışı kodla döner.
function Test-ElectronStarts([string]$root) {
    $exe = Join-Path $root "node_modules\electron\dist\electron.exe"
    if (-not (Test-Path -LiteralPath $exe)) { return $false }
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $exe
    $info.Arguments = '-e "process.exit(0)"'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1"
    try {
        $p = [System.Diagnostics.Process]::Start($info)
        if (-not $p.WaitForExit(60000)) { try { $p.Kill() } catch { }; return $false }
        return ($p.ExitCode -eq 0)
    }
    catch { return $false }
}

# SAC'ın engellediği sürüm hâlâ bekleniyorsa 24 sa içinde yeniden denenmez (her kapanışta kurulum +
# engelleme tekrarlanmasın; bulut itibarı zamanla oluşabilir).
$script:SacRetryHours = 24
function Test-SacBlockedRecently($pending, [string]$wanted) {
    if (-not $wanted -or -not $pending -or "$($pending.sacBlocked)" -ne $wanted) { return $false }
    try { $t = [DateTime]::Parse("$($pending.time)").ToUniversalTime() } catch { return $false }
    return (((Get-Date).ToUniversalTime() - $t).TotalHours -lt $script:SacRetryHours)
}

function Clear-DesktopPending([string]$root) {
    Remove-Item -LiteralPath (Get-DesktopPendingFile $root) -Force -ErrorAction SilentlyContinue
}

# Canlı güncelleme kilidinin adı (live-update.ps1 ile ortak): aynı kökte tek seferde tek kurulum.
function Get-UpdateLockName([string]$root) {
    return "Local\WorkspaceCanliGuncelle-" + [BitConverter]::ToString(
        [Security.Cryptography.SHA1]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($root.ToLowerInvariant()))
    ).Replace("-", "").Substring(0, 16)
}

# Masaüstü paketi dışındaki workspace'ler (kök package.json `workspaces` kalıplarından).
function Get-ServiceWorkspaces([string]$root) {
    $pkg = Get-Content -LiteralPath (Join-Path $root "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $found = @()
    foreach ($pattern in @($pkg.workspaces)) {
        $base = ("$pattern" -replace '/\*$', '')
        $dir = Join-Path $root $base.Replace("/", "\")
        if ("$pattern" -notmatch '/\*$') {
            if (Test-Path -LiteralPath (Join-Path $dir "package.json")) { $found += $base }
            continue
        }
        if (-not (Test-Path -LiteralPath $dir)) { continue }
        foreach ($d in (Get-ChildItem -LiteralPath $dir -Directory | Sort-Object Name)) {
            if (Test-Path -LiteralPath (Join-Path $d.FullName "package.json")) { $found += "$base/$($d.Name)" }
        }
    }
    return @($found | Where-Object { $_ -ne $script:DesktopWorkspace })
}

# Electron dosyalarını başka bir süreç tutuyor mu (çalışan masaüstü uygulaması). Süreç listesine değil
# dosyanın kendisine bakılır: npm'i düşüren şey tam olarak bu kilittir.
function Test-ElectronLocked([string]$root) {
    $dist = Join-Path $root "node_modules\electron\dist"
    foreach ($rel in @("electron.exe", "resources\default_app.asar")) {
        $file = Join-Path $dist $rel
        if (-not (Test-Path -LiteralPath $file)) { continue }
        try {
            $h = [System.IO.File]::Open($file, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::None)
            $h.Close()
        }
        catch [System.IO.IOException] { return $true }
        catch [System.UnauthorizedAccessException] { return $true }
    }
    return $false
}

# Kurulu electron ile kilit dosyasının istediği sürüm: @{ Installed; Wanted } (bilinmeyen = "").
function Get-ElectronVersions([string]$root) {
    $out = "$(& node (Join-Path $PSScriptRoot "desktop-deps.mjs") versions $root)"
    $parts = $out.Split("|")
    return [pscustomobject]@{ Installed = "$($parts[0])"; Wanted = "$(if ($parts.Length -gt 1) { $parts[1] })" }
}

# npm install'ı kökte çalıştırır, çıktıyı günlüğe ekler; çıkış kodunu döndürür.
function Invoke-NpmInstall([string]$root, [string]$log, [string[]]$extra = @()) {
    $more = if ($extra.Count) { " " + ($extra -join " ") } else { "" }
    Push-Location $root
    try {
        cmd.exe /c "npm install --no-audit --no-fund$more >> `"$log`" 2>&1"
        return $LASTEXITCODE
    }
    finally { Pop-Location }
}

# Kökün diskteki gerçek yazımı. npm `cmd.exe /c` ile çalışır ve cmd çalışma klasörünü diskteki yazıma
# çevirir (`C:\Workspace\system` verilse de `C:\workspace\system` görür); npm kökü böyle tanır.
function Get-TrueCasePath([string]$root) {
    Push-Location $root
    try { $seen = "$(cmd.exe /c cd)".Trim() }
    finally { Pop-Location }
    if ($seen -and $seen -ieq $root) { return $seen }
    return $root
}

# Workspace bağlantılarının (node_modules\@workspace\* junction'ları) hedefini kökün gerçek yazımına
# çevirir. npm bağlantı hedefini kök yoluyla büyük/küçük harfe duyarlı karşılaştırır: bağlantılar
# `C:\Workspace\…` diye kurulmuş, kök diskte `C:\workspace\…` ise `--workspace` süzgeçli kurulum "Cannot
# read properties of null (reading 'location')" ile çöker (2026-12-10 denemesi; süzgeçsiz kurulum
# etkilenmez). Yalnız yazımı farklı olan junction yeniden kurulur; hedef klasöre dokunulmaz.
# Dönen: onarılan bağlantı sayısı.
function Repair-WorkspaceLinks([string]$root) {
    $modules = Join-Path $root "node_modules"
    if (-not (Test-Path -LiteralPath $modules)) { return 0 }
    $disk = Get-TrueCasePath $root
    $dirs = @($modules) + @(Get-ChildItem -LiteralPath $modules -Directory -Filter "@*" | ForEach-Object { $_.FullName })
    $fixed = 0
    foreach ($dir in $dirs) {
        foreach ($item in (Get-ChildItem -LiteralPath $dir -Directory -Force | Where-Object { $_.LinkType -eq "Junction" })) {
            $target = "$(@($item.Target)[0])"
            if (-not $target.StartsWith($disk, [StringComparison]::OrdinalIgnoreCase)) { continue }
            if ($target.StartsWith($disk, [StringComparison]::Ordinal)) { continue }
            $wanted = $disk + $target.Substring($disk.Length)
            if (-not (Test-Path -LiteralPath $wanted)) { continue }
            $link = Join-Path $dir $item.Name
            [System.IO.Directory]::Delete($link, $false)   # yalnız bağlantıyı kaldırır
            cmd.exe /c "mklink /J `"$link`" `"$wanted`"" | Out-Null
            if ($LASTEXITCODE -ne 0) { throw "workspace bağlantısı yeniden kurulamadı: $link" }
            $fixed++
        }
    }
    return $fixed
}

# Günlüğe verilen konumdan sonra kilitli dosya hatası yazıldı mı (npm EBUSY/EPERM).
function Test-LockError([string]$log, [long]$from) {
    if (-not (Test-Path -LiteralPath $log)) { return $false }
    $all = [System.IO.File]::ReadAllBytes($log)
    if ($from -lt 0 -or $from -gt $all.Length) { $from = 0 }
    $tail = [System.Text.Encoding]::UTF8.GetString($all, [int]$from, [int]($all.Length - $from))
    return ($tail -match 'npm (error|ERR!) code (EBUSY|EPERM)')
}

# Electron ikilisini indirir/açar (kilit dosyasında kurulum betiği işaretli değil, npm indirmez).
# Kurulu ve sürümü doğruysa install.js hiçbir şey yapmadan döner. Dönen: ikili yerinde mi.
function Install-ElectronBinary([string]$root, [string]$log) {
    $install = Join-Path $root "node_modules\electron\install.js"
    if (-not (Test-Path -LiteralPath $install)) { return $true }   # masaüstü paketi olmayan kurulum
    Push-Location $root
    try { cmd.exe /c "node node_modules\electron\install.js >> `"$log`" 2>&1" }
    finally { Pop-Location }
    return ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath (Join-Path $root "node_modules\electron\dist\electron.exe")))
}

# Güncellemenin bağımlılık adımı. Dönen: @{ Deferred; Detail }. Deferred ise servis bağımlılıkları
# kuruldu, masaüstü adımı ertelendi (kayıt yazıldı). Kurulum hiç yapılamadıysa fırlatır.
function Invoke-DepsInstall([string]$root, [string]$log) {
    $v = Get-ElectronVersions $root
    $changed = [bool]($v.Wanted -and $v.Installed -ne $v.Wanted)
    $locked = Test-ElectronLocked $root
    $reason = ""
    if ($changed -and $locked) {
        # npm'i düşeceği belli olan yola sokma: doğrudan masaüstü paketi hariç kur.
        $reason = "electron $($v.Installed) -> $($v.Wanted); masaüstü uygulaması açık"
    }
    elseif ($changed -and (Get-SmartAppControlState) -eq 1) {
        # SAC açık: yeni ikili engellenebilir. Eski ikiliyi yedekleyip açılışı deneyen yoldan
        # (Complete-DesktopDeps) kurulsun; live-update.ps1 onu hemen ardından çalıştırır.
        $reason = "electron $($v.Installed) -> $($v.Wanted); Akıllı Uygulama Denetimi açık, açılış denenecek"
    }
    else {
        $from = if (Test-Path -LiteralPath $log) { (Get-Item -LiteralPath $log).Length } else { 0 }
        if ((Invoke-NpmInstall $root $log) -eq 0) {
            if ($locked) { return [pscustomobject]@{ Deferred = $false; Detail = "" } }
            if (Install-ElectronBinary $root $log) {
                Clear-DesktopPending $root
                return [pscustomobject]@{ Deferred = $false; Detail = "" }
            }
            # İkili indirilemedi (ağ): servisler güncel, masaüstü adımı sonra yeniden denenir.
            Set-DesktopPending $root "electron ikilisi indirilemedi" $log
            return [pscustomobject]@{ Deferred = $true; Detail = "electron ikilisi indirilemedi" }
        }
        if (-not (Test-LockError $log $from)) { throw "npm install başarısız" }
        $reason = "kilitli dosya (EBUSY/EPERM)"
    }
    [void](Repair-WorkspaceLinks $root)
    $filter = @(Get-ServiceWorkspaces $root | ForEach-Object { "--workspace=$_" }) + "--include-workspace-root"
    if ((Invoke-NpmInstall $root $log $filter) -ne 0) { throw "npm install başarısız (masaüstü paketi hariç de denendi: $reason)" }
    Set-DesktopPending $root $reason $log
    return [pscustomobject]@{ Deferred = $true; Detail = $reason }
}

# Ertelenmiş masaüstü adımını tamamlar. Dönen: "none" (bekleyen yok), "locked" (uygulama hâlâ açık),
# "done", "failed" ya da "blocked" (SAC yeni ikiliyi engelledi). failed/blocked: kayıt durur, eski
# ikili yerine konur, sonra yeniden denenir (blocked: 24 sa sonra).
function Complete-DesktopDeps([string]$root, [string]$log) {
    $pending = Get-DesktopPending $root
    if (-not $pending) { return "none" }
    if (Test-ElectronLocked $root) { return "locked" }
    $electron = Join-Path $root "node_modules\electron"
    $dist = Join-Path $electron "dist"
    $keep = Join-Path $root "node_modules\.electron-dist-prev"
    $v = Get-ElectronVersions $root
    $sac = (Get-SmartAppControlState) -eq 1
    if ($sac -and (Test-SacBlockedRecently $pending $v.Wanted)) { return "blocked" }

    # Yeni ikiliyi önce önbelleğe indir: ağ yoksa hiçbir şeye dokunmadan çık (uygulama açılabilir kalsın).
    if ($v.Wanted -and $v.Wanted -ne $v.Installed -and (Test-Path -LiteralPath (Join-Path $root "node_modules\@electron\get"))) {
        cmd.exe /c "node `"$(Join-Path $PSScriptRoot 'desktop-deps.mjs')`" fetch `"$root`" $($v.Wanted) >> `"$log`" 2>&1"
        if ($LASTEXITCODE -ne 0) { return "failed" }
    }

    # Eski ikili kenara: kurulum ya da açma yarıda kalırsa geri konur.
    $kept = $false
    if (Test-Path -LiteralPath $dist) {
        try {
            if (Test-Path -LiteralPath $keep) { Remove-Item -LiteralPath $keep -Recurse -Force -ErrorAction Stop }
            Move-Item -LiteralPath $dist -Destination $keep -ErrorAction Stop
            $kept = $true
        }
        catch { return "locked" }   # araya uygulama açıldı
    }
    $ok = $false
    try { $ok = ((Invoke-NpmInstall $root $log) -eq 0) -and (Install-ElectronBinary $root $log) }
    catch { $ok = $false }
    $blocked = $false
    if ($ok -and $sac -and $kept -and -not (Test-ElectronStarts $root)) {
        # Yeni ikili bu makinede açılmıyor: uygulama kırılmasın, eskisi geri konur.
        $ok = $false
        $blocked = $true
        "$(Get-Date -Format s) Akıllı Uygulama Denetimi yeni electron'u ($($v.Wanted)) engelledi; eski ikili geri konuyor." |
            Add-Content -Path $log -Encoding UTF8 -ErrorAction SilentlyContinue
    }
    if ($ok) {
        if ($kept) { Remove-Item -LiteralPath $keep -Recurse -Force -ErrorAction SilentlyContinue }
        Clear-DesktopPending $root
        return "done"
    }
    if ($kept -and (Test-Path -LiteralPath $electron)) {
        try {
            if (Test-Path -LiteralPath $dist) { Remove-Item -LiteralPath $dist -Recurse -Force -ErrorAction Stop }
            Move-Item -LiteralPath $keep -Destination $dist -ErrorAction Stop
            [System.IO.File]::WriteAllText((Join-Path $electron "path.txt"), "electron.exe")
        }
        catch { }
    }
    if ($blocked) {
        Set-DesktopPending $root "Akıllı Uygulama Denetimi electron $($v.Wanted) ikilisini engelledi; eski sürüm yerinde" "$($pending.log)" $v.Wanted
        return "blocked"
    }
    return "failed"
}
