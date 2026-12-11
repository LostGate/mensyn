# Mensyn kurulumu, tek satır (PowerShell). İki tür:
#
#   Geliştirici kurulumu (depo <kök>\system'e klonlanır, kod değiştirilebilir):
#     irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
#   Kullanıcı kurulumu (Mensyn-Setup.exe ile aynı sonuç: core\vX, imzalı etiket, Programlar'dan kaldırılır).
#   Exe'yi Akıllı Uygulama Denetimi engellerse yedek yol; Microsoft imzalı powershell.exe ile çalışır:
#     $env:MENSYN_KIND = "user"; irm https://raw.githubusercontent.com/LostGate/mensyn/main/scripts/get-mensyn.ps1 | iex
#   Depo: https://github.com/LostGate/mensyn (sürümler: Releases). Adrese ulaşılamazsa betik nedenini söyleyip durur.
#
# Yerel depodan deneme:
#   $env:MENSYN_REPO = "C:\yol\system"; Get-Content C:\yol\system\scripts\get-mensyn.ps1 -Raw -Encoding UTF8 | iex
#
# iex parametre almadığı için ayarlar ortam değişkeninden:
#   MENSYN_KIND  "user" = kullanıcı kurulumu (varsayılan: geliştirici kurulumu)
#   MENSYN_REPO  git adresi, yerel depo ya da mensyn.bundle dosyası (varsayılan: https://github.com/LostGate/mensyn.git).
#                Bundle (çevrimdışı paket): yanında scripts\setup.ps1 olmalı; yalnız MENSYN_KIND=user ile.
#   MENSYN_RAW   ana deponun ham dosya adresi (setup.ps1 klondan önce buradan alınır; yerel depoda gerekmez)
#   MENSYN_ROOT  kök klasör (varsayılan C:\Mensyn; sorulur)
#   MENSYN_TAG   kullanıcı kurulumunda kurulacak sürüm etiketi (varsayılan: depodaki en yeni sürüm)
#   MENSYN_SETUP_ARGS  setup.ps1'e ek seçenekler (deneme için, ör. "-NoStart -NoSignIn")
#
# Akış: setup.ps1'i alır → kök klasör kuralı (setup.ps1 -CheckRoot) → önkoşullar (setup.ps1 -CheckOnly:
# eksik Node.js/Git/Claude Code'u sorarak resmi kaynaktan kurar) → geliştirici: git clone <kök>\system →
# setup.ps1; kullanıcı: etiketin ağacı geçiciye → setup.ps1 -Bundle <depo> -Tag (yükleyicinin yolu) →
# Programlar kaydı. Kurulum mantığı setup.ps1'de; bu betik yalnız ona ulaştırır.
& {
    $ErrorActionPreference = "Stop"
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $site = "https://github.com/LostGate/mensyn"
    $repo = if ($env:MENSYN_REPO) { $env:MENSYN_REPO } else { "$site.git" }
    $raw = if ($env:MENSYN_RAW) { $env:MENSYN_RAW.TrimEnd("/") } else { "https://raw.githubusercontent.com/LostGate/mensyn/main" }
    # Yayımlanmamış ya da yanlış adreste git kullanıcı adı/parola sormasın, hemen hata versin.
    $promptEnv = @{ GIT_TERMINAL_PROMPT = $env:GIT_TERMINAL_PROMPT; GCM_INTERACTIVE = $env:GCM_INTERACTIVE }
    $env:GIT_TERMINAL_PROMPT = "0"; $env:GCM_INTERACTIVE = "never"
    $local = ($repo -notmatch '^[a-z][a-z0-9+.-]+://|^git@') -and (Test-Path -LiteralPath "$repo\scripts\setup.ps1")
    $bundleFile = (-not $local) -and ($repo -match '\.bundle$') -and (Test-Path -LiteralPath $repo -PathType Leaf)
    if ($local -or $bundleFile) { $repo = (Resolve-Path -LiteralPath $repo).Path }
    $user = $env:MENSYN_KIND -eq "user"
    $extra = @(if ($env:MENSYN_SETUP_ARGS) { $env:MENSYN_SETUP_ARGS -split '\s+' | Where-Object { $_ } })

    function Update-PathEnv {
        $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") + ";" + (Join-Path $env:USERPROFILE ".local\bin")
    }
    function Invoke-Setup([string]$script, [string[]]$arguments) {
        # Ayrı süreç: setup.ps1'in "exit"i bu PowerShell penceresini kapatmasın. Aynı konsolda (sorular
        # yanıtlanabilsin) ve çıktısı işlevin dönüşüne karışmadan: dönen yalnız çıkış kodu.
        $line = (@("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $script) + $arguments | ForEach-Object {
                if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
            }) -join " "
        return (Start-Process powershell.exe -ArgumentList $line -NoNewWindow -Wait -PassThru).ExitCode
    }
    # Uzak depoya ulaşılamadığında anlaşılır neden (yayımlanmamış depo, yanlış adres ya da internet yok).
    function Get-Unreachable([string]$what) {
        "Mensyn deposuna ulaşılamadı: $what`n" +
        "  Depo henüz yayımlanmamış, adres yanlış ya da internet bağlantısı yok olabilir. Depo: $site`n" +
        "  Kurulum paketiniz (Kur.cmd) varsa onu kullanın; yerel depodan denemek için: `$env:MENSYN_REPO = 'C:\yol\system'"
    }
    # En yeni sürüm etiketi (vX.Y.Z ya da vX.Y.Z-beta.N; aynı sürümde kararlı olan betadan yenidir).
    function Get-LatestTag([string]$source) {
        $tags = git ls-remote --tags --refs $source "v*" | ForEach-Object { ($_ -split "refs/tags/")[1] }
        if ($LASTEXITCODE -ne 0) { throw (Get-Unreachable $source) }
        $tags | Where-Object { $_ -match '^v(\d+)\.(\d+)\.(\d+)(-beta\.(\d+))?$' } |
            Sort-Object { [int]($_ -replace '^v(\d+).*', '$1') }, { [int]($_ -replace '^v\d+\.(\d+).*', '$1') },
                { [int]($_ -replace '^v\d+\.\d+\.(\d+).*', '$1') }, { [int](-not ($_ -match '-beta')) },
                { if ($_ -match '-beta\.(\d+)$') { [int]$Matches[1] } else { 0 } } |
            Select-Object -Last 1
    }
    # Programlar kaydı: Mensyn-Setup.exe'nin yazdığıyla aynı (mensyn.iss [Registry]).
    function Register-Uninstall([string]$root, [string]$src, [string]$tag) {
        $dir = Join-Path $root "uninstall"
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        Copy-Item -LiteralPath (Join-Path $src "scripts\uninstall.ps1") -Destination $dir -Force
        Copy-Item -LiteralPath (Join-Path $src "apps\desktop\workspace.ico") -Destination (Join-Path $dir "mensyn.ico") -Force
        $lang = if ((Get-UICulture).TwoLetterISOLanguageName -eq "tr") { "tr" } else { "en" }
        $ps = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
        $key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"
        New-Item -Path $key -Force | Out-Null
        $values = @{
            DisplayName = "Mensyn"; DisplayVersion = $tag -replace '^v', ''; Publisher = "Mensyn"
            DisplayIcon = Join-Path $dir "mensyn.ico"; InstallLocation = $root
            UninstallString = "`"$ps`" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$dir\uninstall.ps1`" -Root `"$root`" -Lang $lang -Interactive"
        }
        foreach ($name in $values.Keys) { New-ItemProperty -Path $key -Name $name -Value $values[$name] -PropertyType String -Force | Out-Null }
        foreach ($name in @("NoModify", "NoRepair")) { New-ItemProperty -Path $key -Name $name -Value 1 -PropertyType DWord -Force | Out-Null }
    }

    try {
        if ($env:OS -ne "Windows_NT") { throw "Mensyn yalnız Windows'ta çalışır." }
        if ($bundleFile -and -not $user) { throw "Paketten (mensyn.bundle) yalnız kullanıcı kurulumu yapılır: `$env:MENSYN_KIND = 'user'" }
        Write-Host $(if ($user) { "Mensyn kurulumu" } else { "Mensyn geliştirici kurulumu" }) -ForegroundColor White
        Write-Host "Kaynak: $repo"

        # 1) setup.ps1 (klondan önce: önkoşullar ve klasör kuralı için)
        $work = Join-Path $env:TEMP "mensyn-get-$PID"
        New-Item -ItemType Directory -Force -Path (Join-Path $work "scripts") | Out-Null
        $setup = Join-Path $work "scripts\setup.ps1"
        if ($local) { Copy-Item -LiteralPath (Join-Path $repo "scripts\setup.ps1") -Destination $setup }
        elseif ($bundleFile) { Copy-Item -LiteralPath (Join-Path (Split-Path -Parent $repo) "scripts\setup.ps1") -Destination $setup }
        else {
            try { Invoke-WebRequest -UseBasicParsing "$raw/scripts/setup.ps1" -OutFile $setup }
            catch { throw (Get-Unreachable "$raw/scripts/setup.ps1 ($($_.Exception.Message))") }
        }

        # 2) Kök klasör
        $root = $env:MENSYN_ROOT
        if (-not $root) {
            $answer = Read-Host "Kurulum klasörü [C:\Mensyn]"
            $root = if ($answer) { $answer.Trim() } else { "C:\Mensyn" }
        }
        $root = [IO.Path]::GetFullPath($root).TrimEnd("\")
        $system = Join-Path $root "system"
        $existing = if ($user) { Test-Path -LiteralPath (Join-Path $root "core\versions.json") } else { Test-Path -LiteralPath (Join-Path $system ".git") }
        if (-not $existing) {
            $problem = (& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $setup -CheckRoot -Root $root) -join " "
            if ($LASTEXITCODE -ne 0) { throw $problem }
        }

        # 3) Önkoşullar (eksikse sorarak kurar)
        if ((Invoke-Setup $setup @("-CheckOnly")) -ne 0) { throw "Önkoşullar tamamlanmadı; yukarıdaki eksikleri kurup komutu tekrar çalıştırın." }
        Update-PathEnv

        if ($user) {
            # 4) Kullanıcı kurulumu: etiketin ağacı (setup.ps1 + core-update.mjs) → setup.ps1 -Bundle <depo>.
            #    İmza denetimi, sürüm klasörü ve paketler core-update adopt'ta (yükleyiciyle aynı yol).
            $tag = if ($env:MENSYN_TAG) { $env:MENSYN_TAG } else { Get-LatestTag $repo }
            if (-not $tag) { throw "Depoda sürüm etiketi yok: $repo" }
            Write-Host "Sürüm: $tag"
            $src = Join-Path $work "src"
            git -c advice.detachedHead=false clone --quiet $(if ($bundleFile) { "--no-tags" } else { "--depth=1" }) --branch $tag $(if ($local) { "file:///$($repo -replace '\\', '/')" } else { $repo }) $src
            if ($LASTEXITCODE -ne 0) { throw "Sürüm $tag indirilemedi: $repo (etiket yok ya da depoya ulaşılamadı)." }
            $code = Invoke-Setup (Join-Path $src "scripts\setup.ps1") (@("-Root", $root, "-Bundle", $repo, "-Tag", $tag) + $extra)
            if ($code -ne 0) { throw "Kurulum tamamlanamadı (kod $code). Günlük: $root\data\logs" }
            Register-Uninstall $root $src $tag
            Write-Host "Kaldırmak için: Ayarlar > Uygulamalar > Yüklü uygulamalar > Mensyn > Kaldır (verileriniz ve projeleriniz kalır)."
        }
        else {
            # 4) Depo
            if ($existing) { Write-Host "Depo zaten var: $system (klonlama atlandı)" }
            else {
                New-Item -ItemType Directory -Force -Path $root | Out-Null
                git clone $repo $system
                if ($LASTEXITCODE -ne 0) { throw (Get-Unreachable "git clone $repo") }
            }

            # 5) Kurulum (geliştirici: depo yerinde kurulur)
            $code = Invoke-Setup (Join-Path $system "scripts\setup.ps1") (@("-Root", $root) + $extra)
            if ($code -ne 0) { throw "Kurulum tamamlanamadı (kod $code). Günlük: $root\data\logs" }
        }
    }
    catch {
        Write-Host ""
        Write-Host "Mensyn kurulamadı: $($_.Exception.Message)" -ForegroundColor Red
    }
    finally {
        foreach ($k in $promptEnv.Keys) { [Environment]::SetEnvironmentVariable($k, $promptEnv[$k]) }
        if ($work -and (Test-Path -LiteralPath $work)) {
            & cmd.exe /d /c "attrib -r `"$work\*`" /s /d >nul 2>&1 & rmdir /s /q `"$work`" >nul 2>&1"
        }
    }
}
