# Workspace tek komutla kurulum (yalnız Windows). Tekrar çalıştırmak güvenlidir: yapılmış adımları atlar,
# eksik kalanları tamamlar; var olan .env, setup.json, profil ve veriye dokunmaz.
#
# Yollar:
#   Paketten: KUR.cmd (install.ps1)  → bu betik, -Kaynak <paket>\sistem
#   Depodan:  npm run setup          → bu betik, kaynak deponun kendisi. Depo <kök>\system'e klonlandıysa
#                                      yerinde kurulur; başka yerdeyse son commit <kök>\system'e klonlanır.
#
# Claude Code pakete konmaz: kurulu değilse Anthropic'in resmi kurucusu önerilir (onayla çalışır) ve
# giriş Anthropic'in kendi penceresinde, kullanıcının kendi hesabıyla yapılır.
#
# Kullanıcı kurulumu (Mensyn-Setup.exe; yedek yol get-mensyn.ps1): -Bundle <mensyn.bundle | depo> -Tag vX.Y.Z → sürüm klasörü düzeni
#   (<kök>\coreX, `system` bağlantısı; core-update.mjs adopt, imzalı etiket). Kaynak o zaman yükleyicinin açtığı
#   küçük ağaçtır (scripts + packages\shared); geri kalan adımlar sürüm klasöründen yürür.
# Yükleyici için: -CheckRoot yalnız kök klasör kuralını denetler (çıktı: sorun metni, çıkış 1);
#   -Progress (ya da MENSYN_PROGRESS=1) iken her adım "##mensyn:step:<anahtar>" satırı da yazar (ilerleme ekranı).
#
# Örnek, soru sormadan:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1 -Kok D:\Workspace -Ad Ada -Sessiz
# Yalnız önkoşul denetimi: -YalnizDenetim
# Claude Code klasör güveni: soru sormadan onay için -TrustFolder (-GuvenVer); yükleyicide onay kutusu.
# Deneme/test: -BaslatmaYok -UygulamaYok -GirisYok -KisayolYok -BagimlilikYok -OnkosulYok

param(
    [Alias('Kok')][string]$Root,
    [Alias('Ad')][string]$Name,
    [int]$Port = 0,
    [Alias('Kaynak')][string]$Source,
    [Alias('Sablonlar')][string]$Templates,
    [Alias('Tur')][ValidateSet('tam', 'buro')][string]$Kind = 'tam',
    [Alias('Sessiz')][switch]$Unattended,
    [Alias('OnkosulKur')][switch]$InstallPrereqs,
    [Alias('OtomatikBaslat')][switch]$Autostart,
    [Alias('BaslatmaYok')][switch]$NoStart,
    [Alias('UygulamaYok')][switch]$NoApp,
    [Alias('GirisYok')][switch]$NoSignIn,
    [Alias('KisayolYok')][switch]$NoShortcut,
    [Alias('BagimlilikYok')][switch]$NoDeps,
    [Alias('OnkosulYok')][switch]$SkipPrereqs,
    [Alias('YalnizDenetim')][switch]$CheckOnly,
    [string]$Bundle,
    [string]$Tag,
    [string]$Upstream,
    [switch]$CheckRoot,
    [switch]$Progress,
    [Alias('GuvenVer')][switch]$TrustFolder
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$interactive = -not $Unattended
# Çalışan bir Mensyn'den (ekip terminali, yükleyiciyi başlatan pencere) devralınan ayarlar bu kurulumun
# .env'ini ezmesin: başlatılan servisler DB_PATH/WEB_PORT/LOG_DIR'i ortamdan .env'e tercih eder.
Get-ChildItem env: | Where-Object { $_.Name -match '^(WORKSPACE_|DB_PATH$|LOG_DIR$|WEB_PORT$)' } | ForEach-Object { Remove-Item "env:$($_.Name)" }
if ($Progress) { $env:MENSYN_PROGRESS = "1" }

# Günlük: kök seçilene dek bellekte, sonra <veri>\logs\setup-<zaman>.log ------------------------------
$script:logBuffer = New-Object System.Collections.Generic.List[string]
$script:logFile = $null
function Write-Log([string]$text) {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text"
    if ($script:logFile) { Add-Content -LiteralPath $script:logFile -Value $line -Encoding UTF8 }
    else { $script:logBuffer.Add($line) }
}
function Step([string]$t, [string]$key) {
    if ($key -and $env:MENSYN_PROGRESS -eq "1") { Write-Host "##mensyn:step:$key" }
    Write-Host ""; Write-Host "==> $t" -ForegroundColor Cyan; Write-Log "==> $t"
}
function Info([string]$t) { Write-Host "    $t"; Write-Log "    $t" }
function Warn([string]$t) { Write-Host "    ! $t" -ForegroundColor Yellow; Write-Log "    ! $t" }
function Ask([string]$question, [string]$default) {
    if (-not $interactive) { return $default }
    $a = Read-Host $question
    if ($a) { return $a.Trim() } else { return $default }
}
function Confirm-Step([string]$question) {
    if (-not $interactive) { return $false }
    return ((Read-Host "$question (E/H)") -match '^[eEyY]')
}
function Test-Command([string]$command) { [bool](Get-Command $command -ErrorAction SilentlyContinue) }
function Update-PathEnv {
    # Yalnız bir önkoşul kurulduktan sonra: yeni programın PATH'i bu oturuma gelsin.
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
    $local = Join-Path $env:USERPROFILE ".local\bin"
    if ($env:Path -notlike "*$local*") { $env:Path += ";$local" }
}
# cmd stderr'i stdout'a katar (PowerShell 5.1'de 2>&1 hata kaydı üretmesin); çıktı ekrana ve günlüğe.
function Invoke-Native([string]$commandLine, [string]$workDir) {
    Push-Location -LiteralPath $workDir
    try {
        cmd.exe /d /c "$commandLine 2>&1" | ForEach-Object { Info $_ }
        return $LASTEXITCODE
    }
    finally { Pop-Location }
}
function Get-Version([string]$folder) {
    $file = Join-Path $folder "SURUM.txt"
    if (Test-Path -LiteralPath $file) { return (Get-Content -LiteralPath $file -Raw).Trim() }
    if (Test-Path -LiteralPath (Join-Path $folder ".git")) {
        $h = (cmd.exe /d /c "git -C `"$folder`" rev-parse --short HEAD 2>nul")
        if ($h) { return "git-$h" }
    }
    return ""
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

# Kök klasör kuralı (yükleyicinin klasör ekranı da bunu -CheckRoot ile sorar). Sorun yoksa boş metin.
function Get-RootProblem([string]$folder) {
    if ($folder -match '\s') { return "Kurulum klasörü boşluk içermesin: $folder" }
    foreach ($bad in @([Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("MyDocuments"), $env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial)) {
        if ($bad -and ($folder + "\").StartsWith($bad.TrimEnd("\") + "\", [StringComparison]::OrdinalIgnoreCase)) {
            return "Kurulum klasörü Masaüstü, Belgeler ya da OneDrive altında olmasın (eşitleme dosyaları kilitler): $folder"
        }
    }
    if (Test-Path -LiteralPath $folder -PathType Leaf) { return "Bu bir dosya, klasör değil: $folder" }
    return ""
}

function Read-EnvValue([string]$file, [string]$key) {
    if (-not (Test-Path -LiteralPath $file)) { return "" }
    foreach ($line in Get-Content -LiteralPath $file -Encoding UTF8) {
        if ($line -match "^\s*$key\s*=\s*([^#]*)") { return $Matches[1].Trim() }
    }
    return ""
}

if ($CheckRoot) {
    $full = try { [IO.Path]::GetFullPath($Root).TrimEnd("\") } catch { "" }
    $problem = if (-not $Root -or -not $full) { "Geçerli bir klasör yolu girin." } else { Get-RootProblem $full }
    # Kullanıcı kurulumu `system`i bağlantı olarak kurar: orada gerçek bir klasör (geliştirici kurulumu) varsa dokunulmaz.
    $sys = if ($full) { Join-Path $full "system" } else { "" }
    if (-not $problem -and $sys -and (Test-Path -LiteralPath $sys) -and -not ((Get-Item -LiteralPath $sys -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        $problem = "Bu klasörde geliştirici kurulumu var ($sys). Başka bir klasör seçin."
    }
    if ($problem) { Write-Host $problem; exit 1 }
    exit 0
}

try {
    if ($env:OS -ne "Windows_NT") { throw "Mensyn yalnız Windows'ta çalışır." }
    if ($Bundle -and -not $Tag) { throw "-Bundle ile -Tag de verilmeli." }
    # -Bundle: yükleyicinin git paketi ya da depo adresi (tek satırlık kullanıcı kurulumu: get-mensyn.ps1).
    if ($Bundle -and $Bundle -notmatch '^[a-z][a-z0-9+.-]+://|^git@') { $Bundle = (Resolve-Path -LiteralPath $Bundle).Path }
    if (-not $Source) { $Source = Split-Path -Parent $PSScriptRoot }
    $Source = (Resolve-Path -LiteralPath $Source).Path.TrimEnd("\")
    if (-not $Templates) { $Templates = Join-Path $Source "scripts\setup-templates" }
    $version = if ($Tag) { $Tag } else { Get-Version $Source }
    Write-Host "Mensyn kurulumu$(if ($version) { " — sürüm $version" })" -ForegroundColor White
    Write-Log "Kaynak: $Source · tür: $Kind · sürüm: $version"

    # 1) Önkoşullar ---------------------------------------------------------------------------------
    $missing = @()
    if ($SkipPrereqs) {
        Step "Önkoşullar (denetim atlandı: -OnkosulYok)" "prereqs"
    }
    else {
        Step "Önkoşullar" "prereqs"
        # Node.js: package.json engines ile aynı (>=24 <25).
        $nodeVersion = if (Test-Command node) { (node -v) } else { "" }
        if ($nodeVersion -match "^v24\.") { Info "Node.js: $nodeVersion" }
        elseif ($InstallPrereqs -or (Confirm-Step "Node.js 24 $(if ($nodeVersion) { "değil ($nodeVersion)" } else { 'yok' }). nodejs.org'dan Node.js 24 kurulsun mu?")) {
            $arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
            $base = "https://nodejs.org/dist/latest-v24.x"
            $sum = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content -split "`n" |
                Where-Object { $_ -match "node-v24\.\d+\.\d+-$arch\.msi$" } | Select-Object -First 1
            if (-not $sum) { throw "Node.js 24 kurulum dosyası bulunamadı ($base)." }
            $hash, $file = $sum.Trim() -split "\s+"
            $msi = Join-Path $env:TEMP $file
            Info "İndiriliyor: $file"
            Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile $msi
            if ((Get-FileHash $msi -Algorithm SHA256).Hash.ToLower() -ne $hash.ToLower()) { throw "Node.js dosyasının doğrulaması tutmadı." }
            Info "Kuruluyor (yönetici izni sorulabilir)..."
            $p = Start-Process msiexec.exe -ArgumentList @("/i", "`"$msi`"", "/passive", "/norestart") -Verb RunAs -Wait -PassThru
            if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) { throw "Node.js kurulumu başarısız (kod $($p.ExitCode))." }
            Update-PathEnv
            if (-not ((node -v) -match "^v24\.")) { throw "Node.js 24 kuruldu ama bulunamadı; yeni bir pencerede kurulumu tekrar çalıştırın." }
            Info "Node.js kuruldu: $(node -v)"
        }
        else { $missing += "Node.js 24 (https://nodejs.org)" ; Warn "Node.js 24 gerekli$(if ($nodeVersion) { "; kurulu: $nodeVersion" })." }

        if (Test-Command git) { Info "Git: $((git --version) -replace '^git version ', '')" }
        elseif ($InstallPrereqs -or (Confirm-Step "Git yok. Resmi kaynaktan (winget ya da git-for-windows) kurulsun mu?")) {
            if (Test-Command winget) {
                winget install --id Git.Git -e --silent --accept-package-agreements --accept-source-agreements
            }
            if (-not (Test-Command git) -and -not (Test-Path "$env:ProgramFiles\Git\cmd\git.exe")) {
                # winget yoksa (yeni kullanıcı profili, Sandbox) Git for Windows'un resmi sürüm sayfasından;
                # GitHub'ın verdiği SHA-256 özetiyle doğrulanır.
                $arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "64-bit" }
                $rel = Invoke-RestMethod -UseBasicParsing "https://api.github.com/repos/git-for-windows/git/releases/latest" -Headers @{ "User-Agent" = "mensyn-setup" }
                $asset = $rel.assets | Where-Object { $_.name -match "^Git-[\d.]+-$arch\.exe$" } | Select-Object -First 1
                if (-not $asset) { throw "Git kurulum dosyası bulunamadı. https://git-scm.com/download/win adresinden kurup tekrar deneyin." }
                $exe = Join-Path $env:TEMP $asset.name
                Info "İndiriliyor: $($asset.name)"
                Invoke-WebRequest -UseBasicParsing $asset.browser_download_url -OutFile $exe
                if ($asset.digest -and ("sha256:" + (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower()) -ne $asset.digest.ToLower()) { throw "Git dosyasının doğrulaması tutmadı." }
                Info "Kuruluyor (yönetici izni sorulabilir)..."
                $p = Start-Process $exe -ArgumentList @("/VERYSILENT", "/NORESTART", "/NOCANCEL", "/SP-", "/SUPPRESSMSGBOXES") -Verb RunAs -Wait -PassThru
                if ($p.ExitCode -ne 0) { throw "Git kurulumu başarısız (kod $($p.ExitCode))." }
            }
            Update-PathEnv
            if (-not (Test-Command git)) { $env:Path += ";$env:ProgramFiles\Git\cmd" }
            if (-not (Test-Command git)) { throw "Git kuruldu ama bulunamadı; yeni bir pencerede tekrar deneyin." }
            Info "Git kuruldu: $(git --version)"
        }
        else { $missing += "Git (https://git-scm.com/download/win)"; Warn "Git gerekli." }

        # Claude Code: en düşük sürüm koordinatörün kabul ettiği sürüm (apps/coordinator/src/claude/exe.ts).
        $minClaude = [version]"0.0"
        $exeTs = Join-Path $Source "apps\coordinator\src\claude\exe.ts"
        if (Test-Path -LiteralPath $exeTs) {
            $m = Select-String -LiteralPath $exeTs -Pattern 'MIN_CLAUDE_VERSION\s*=\s*"(\d+\.\d+\.\d+)"' | Select-Object -First 1
            if ($m) { $minClaude = [version]$m.Matches[0].Groups[1].Value }
        }
        $claudeVersion = $null
        if (Test-Command claude) {
            $out = (cmd.exe /d /c "claude --version 2>nul") | Out-String
            $claudeVersion = if ($out -match '(\d+\.\d+\.\d+)') { [version]$Matches[1] } else { [version]"0.0" }
        }
        if (-not $claudeVersion -and ($InstallPrereqs -or (Confirm-Step "Claude Code yok. Anthropic'in resmi kurucusuyla (claude.ai/install.ps1) kurulsun mu?"))) {
            Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
            Update-PathEnv
            $local = Join-Path $env:USERPROFILE ".local\bin"
            $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
            if ($userPath -notlike "*$local*") { [Environment]::SetEnvironmentVariable("Path", "$userPath;$local", "User") }
            if (-not (Test-Command claude)) { throw "Claude Code kuruldu ama bulunamadı; yeni bir pencerede tekrar deneyin." }
            $out = (cmd.exe /d /c "claude --version 2>nul") | Out-String
            $claudeVersion = if ($out -match '(\d+\.\d+\.\d+)') { [version]$Matches[1] } else { [version]"0.0" }
        }
        if (-not $claudeVersion) {
            $missing += "Claude Code (PowerShell: irm https://claude.ai/install.ps1 | iex)"
            Warn "Claude Code gerekli."
        }
        elseif ($claudeVersion -lt $minClaude) {
            if ($InstallPrereqs -or (Confirm-Step "Claude Code $claudeVersion, en az $minClaude gerekli. 'claude update' çalıştırılsın mı?")) {
                cmd.exe /d /c "claude update" | Out-Null
                $out = (cmd.exe /d /c "claude --version 2>nul") | Out-String
                if ($out -match '(\d+\.\d+\.\d+)') { $claudeVersion = [version]$Matches[1] }
            }
            if ($claudeVersion -lt $minClaude) { $missing += "Claude Code $minClaude+ (claude update)"; Warn "Claude Code $claudeVersion eski; en az $minClaude." }
            else { Info "Claude Code: $claudeVersion" }
        }
        else { Info "Claude Code: $claudeVersion (en az $minClaude)" }

        if ($env:ANTHROPIC_API_KEY) {
            Warn "ANTHROPIC_API_KEY tanımlı. Abonelik girişiyle çalışırken anahtar Claude süreçlerine geçirilmez; kaldırın ya da .env'de CLAUDE_AUTH=apikey seçin."
        }
    }
    if ($CheckOnly) {
        if ($missing.Count) { Write-Host ""; Write-Host "Eksik: $($missing -join ' · ')" -ForegroundColor Yellow; exit 1 }
        Write-Host ""; Write-Host "Önkoşullar tamam." -ForegroundColor Green; exit 0
    }
    if ($missing.Count) { throw "Eksik önkoşul: $($missing -join ' · '). Kurup bu komutu tekrar çalıştırın." }

    # 2) Kurulum klasörü ------------------------------------------------------------------------------
    if (-not $Root) {
        # Depo <x>\system ya da <x>\sistem içindeyse yerinde kurulum: kök <x>.
        $leaf = Split-Path -Leaf $Source
        $default = if ($leaf -in @("system", "sistem") -and (Test-Path -LiteralPath (Join-Path $Source ".git"))) { Split-Path -Parent $Source } else { "C:\Workspace" }
        $Root = Ask "Kurulum klasörü [$default]" $default
    }
    $Root = [IO.Path]::GetFullPath($Root).TrimEnd("\")
    $problem = Get-RootProblem $Root
    if ($problem) { throw $problem }
    # Eski düzen (sistem\, veri\) varsa sürdürülür; yoksa yeni düzen (setup-files.mjs layout ile aynı).
    $legacy = -not (Test-Path -LiteralPath (Join-Path $Root "data")) -and ((Test-Path -LiteralPath (Join-Path $Root "veri")) -or (Test-Path -LiteralPath (Join-Path $Root "sistem")))
    $system = Join-Path $Root $(if ($legacy) { "sistem" } else { "system" })
    $data = Join-Path $Root $(if ($legacy) { "veri" } else { "data" })
    $logDir = Join-Path $data "logs"
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $script:logFile = Join-Path $logDir "setup-$(Get-Date -Format 'yyyyMMdd-HHmmss').log"
    [IO.File]::WriteAllLines($script:logFile, $script:logBuffer, (New-Object Text.UTF8Encoding $false))
    Step "Kurulum klasörü: $Root" "folder"
    Info "Sistem: $system · Veri: $data · Günlük: $script:logFile"

    # 3) Sistem kodu ------------------------------------------------------------------------------------
    Step "Sistem kodu" "code"
    $inPlace = $Source -ieq $system
    if ($Bundle) {
        # Kullanıcı kurulumu: yalın klon + imzalı etiketten sürüm klasörü + `system` bağlantısı, paketler ve
        # arayüz derlemesiyle birlikte (core-update.mjs adopt; güncelleme akışıyla aynı kod). Tekrar
        # çalıştırmak güvenli: var olan klon ve sürüm klasörü kullanılır.
        if ($legacy) { throw "Bu klasörde eski düzende bir kurulum var. Başka bir klasör seçin." }
        if ((Test-Path -LiteralPath $system) -and -not ((Get-Item -LiteralPath $system -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Bu klasörde geliştirici kurulumu var ($system). Başka bir klasör seçin."
        }
        $repo = Join-Path $Root "core\repo.git"
        if (Test-Path -LiteralPath $system) {
            # Zaten kullanıcı kurulumu: sürüm uygulamadan güncellenir; eski bir yükleyici sürümü geri almasın.
            $active = Split-Path -Leaf ((Get-Item -LiteralPath $system -Force).Target | Select-Object -First 1)
            Info "Zaten kurulu ($active); dosyalar değiştirilmedi. Bu çalıştırma eksikleri tamamlar."
        }
        else {
            Info "Mensyn $Tag açılıyor; paketler kuruluyor ve arayüz derleniyor (birkaç dakika sürebilir)..."
            # Yarıda kalmış önceki denemenin klonu varsa etiketler bu paketten alınır.
            if (Test-Path -LiteralPath $repo) { git -C $repo remote set-url origin $Bundle }
            $adopt = Join-Path $Source "scripts\core-update.mjs"
            $code = Invoke-Native "node `"$adopt`" adopt --root `"$Root`" --upstream `"$Bundle`" --tag $Tag$(if ($NoDeps) { ' --skip-install' })" $Root
            if ($code -ne 0) { throw "Mensyn dosyaları kurulamadı (kod $code). Ayrıntı: $logDir\update.log" }
            if ($Upstream) { git -C $repo remote set-url origin $Upstream; Info "Güncellemeler: $Upstream" }
        }
        # Paketler adopt'ta kuruldu: aşağıdaki "Paketler" adımı aynı kilit dosyası için tekrar npm ci yapmasın.
        $stamp = Join-Path $system "node_modules\.workspace-setup"
        if ((Test-Path -LiteralPath (Join-Path $system "node_modules")) -and -not (Test-Path -LiteralPath $stamp)) {
            Set-Content -LiteralPath $stamp -Value (Get-FileHash -LiteralPath (Join-Path $system "package-lock.json") -Algorithm SHA256).Hash -Encoding ascii
        }
        $Source = $system
        $Templates = Join-Path $system "scripts\setup-templates"
    }
    elseif ($inPlace) {
        Info "Kaynak kurulum klasörünün kendisi; kopyalanmadı."
    }
    elseif (Test-Path -LiteralPath (Join-Path $system ".git")) {
        $installed = Get-Version $system
        if ($version -and $installed -and $version -ne $installed) {
            Warn "Kurulu sürüm $installed, kaynak $version. Kod değiştirilmedi; güncellemek için GUNCELLE.cmd. Bu çalıştırma eksikleri tamamlar."
        }
        else { Info "Zaten kurulu ($installed); kopyalama atlandı." }
    }
    elseif (Test-Path -LiteralPath (Join-Path $Source ".git")) {
        # Depodan: son commit klonlanır (commit'lenmemiş değişiklik ve .env gelmez); uzak adres korunur.
        if ((Test-Path -LiteralPath $system) -and (Get-ChildItem -LiteralPath $system -Force | Select-Object -First 1)) {
            throw "$system boş değil ve git deposu değil. İçine bakıp boşaltın ya da başka bir kurulum klasörü seçin."
        }
        $code = Invoke-Native "git clone --quiet --no-hardlinks `"$Source`" `"$system`"" $Root
        if ($code -ne 0) { throw "git clone başarısız (kod $code)." }
        $origin = (cmd.exe /d /c "git -C `"$Source`" remote get-url origin 2>nul")
        if ($origin) { git -C $system remote set-url origin $origin } else { git -C $system remote remove origin }
        git -C $system checkout -q -B main
        Info "Klonlandı: $(Get-Version $system)"
    }
    else {
        # Paketten: kopya + yeni depo. Yarıda kalmış kopya aynı dosyalarla tamamlanır.
        robocopy $Source $system /E /XD node_modules .git .next .next-b /XF .env .calisan.pids /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "Sistem dosyaları kopyalanamadı (robocopy $LASTEXITCODE)." }
        Info "Kopyalandı."
    }
    if (-not (Test-Path -LiteralPath (Join-Path $system ".git"))) {
        Push-Location -LiteralPath $system
        try {
            git init -q -b main
            git config core.autocrlf false
            if (-not (git config user.email)) { git config user.name "Mensyn"; git config user.email "workspace@localhost" }
            git add -A
            git commit -q -m "Install Mensyn $version"
            if ($LASTEXITCODE -ne 0) { throw "İlk commit oluşturulamadı." }
            Info "Git deposu hazır (main)."
        }
        finally { Pop-Location }
    }

    # 4) Port, .env, setup.json, profil -----------------------------------------------------------------
    Step "Ayar dosyaları" "settings"
    $envFile = Resolve-EnvFile $system
    $existingPort = Read-EnvValue $envFile "WEB_PORT"
    if ($existingPort) {
        $Port = [int]$existingPort
        Info "Port: $Port (.env'den)"
    }
    else {
        $prefer = if ($Port) { $Port } else { 4100 }
        $picked = [int]((& node (Join-Path $system "scripts\setup-files.mjs") port --prefer $prefer | Out-String).Trim())
        if ($LASTEXITCODE -ne 0 -or -not $picked) { throw "Boş port bulunamadı." }
        if ($picked -ne $prefer) { Warn "Port $prefer dolu; $picked kullanılacak." }
        $Port = $picked
        Info "Port: $Port"
    }
    if (-not $Name -and -not (Test-Path -LiteralPath (Join-Path $data "setup.json")) -and -not (Test-Path -LiteralPath (Join-Path $data "kurulum.json"))) {
        $Name = Ask "Adınız (ekip size nasıl hitap etsin; boş bırakırsanız ilk açılışta karşılama ekranı sorar)" ""
    }
    $lang = if ((Get-UICulture).TwoLetterISOLanguageName -eq "tr") { "tr" } else { "en" }
    $fileArgs = @("files", "--root", $Root, "--system", $system, "--templates", $Templates, "--port", $Port, "--lang", $lang, "--kind", $Kind)
    if ($Name) { $fileArgs += @("--name", $Name) }
    $out = & node (Join-Path $system "scripts\setup-files.mjs") @fileArgs
    if ($LASTEXITCODE -ne 0) { throw "Ayar dosyaları yazılamadı." }
    foreach ($line in $out) { Info $line }
    if ($Bundle) {
        # Kullanıcı kurulumu başkası içindir: geliştirme deposunun örnek projesi eklenmez (açık kaynak paketiyle aynı).
        $envFile = Resolve-EnvFile $system
        if ((Test-Path -LiteralPath $envFile) -and -not (Read-EnvValue $envFile "WORKSPACE_SAMPLE_PROJECT")) {
            Add-Content -LiteralPath $envFile -Value "`n# Kullanıcı kurulumu: örnek proje eklenmez.`nWORKSPACE_SAMPLE_PROJECT=0" -Encoding UTF8
        }
    }

    # 4b) Claude Code klasör güveni: kullanıcı bir kez onaylarsa kök güvenilir yazılır (claude-trust.mjs);
    # ekip terminalleri ve kökün altındaki çalışma klasörleri "Bu klasöre güveniyor musunuz?" sormaz.
    $trustScript = Join-Path $system "packages\shared\src\claude-trust.mjs"
    if (Test-Path -LiteralPath $trustScript) {
        Step "Claude Code klasör güveni" "trust"
        $trustQuestion = "Claude Code bu klasöre ($Root) güvensin mi? Ekip terminalleri ve çalışma klasörleri tek tek güven sormaz."
        $trusted = $false
        try { $trusted = [bool]((& node $trustScript status --root $Root | Out-String | ConvertFrom-Json).trusted) } catch { }
        if ($trusted) { Info "Claude Code bu klasöre zaten güveniyor." }
        elseif ($TrustFolder -or (Confirm-Step $trustQuestion)) {
            $out = & node $trustScript grant --root $Root --record (Resolve-EnvFile $system)
            if ($LASTEXITCODE -ne 0) { Warn "Güven yazılamadı; terminaller ilk açılışta soracak." } else { foreach ($line in $out) { Info $line } }
        }
        else { Info "Atlandı: her terminal ilk açılışta klasör güvenini soracak." }
    }

    # 5) Paketler ve arayüz derlemesi ---------------------------------------------------------------------
    if ($NoDeps) {
        Step "Paketler ve arayüz (atlandı: -BagimlilikYok)" "packages"
    }
    else {
        Step "Paketler" "packages"
        $lockHash = (Get-FileHash -LiteralPath (Join-Path $system "package-lock.json") -Algorithm SHA256).Hash
        $stamp = Join-Path $system "node_modules\.workspace-setup"
        if ((Test-Path -LiteralPath $stamp) -and ((Get-Content -LiteralPath $stamp -Raw).Trim() -eq $lockHash)) {
            Info "Güncel; atlandı."
        }
        else {
            Info "npm ci (birkaç dakika sürebilir)..."
            $code = Invoke-Native "npm ci --no-audit --no-fund --update-notifier=false --loglevel=error" $system
            if ($code -ne 0) { throw "npm ci başarısız (kod $code). Ağ bağlantısını kontrol edip bu komutu tekrar çalıştırın." }
            Set-Content -LiteralPath $stamp -Value $lockHash -Encoding ascii
            Info "Tamam."
        }
        # Electron ikilisi: kilit dosyasında electron'un kurulum betiği işaretli olmadığı için npm ci indirmiyor
        # (2026-12-05 boş makine denemesi). install.js zaten kuruluysa hemen çıkar; tekrar çalıştırmak güvenli.
        $electronInstall = Join-Path $system "node_modules\electron\install.js"
        if (Test-Path -LiteralPath $electronInstall) {
            $code = Invoke-Native "node node_modules\electron\install.js" $system
            if ($code -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $system "node_modules\electron\dist\electron.exe"))) {
                throw "Masaüstü uygulaması (Electron) indirilemedi (kod $code). Ağ bağlantısını kontrol edip bu komutu tekrar çalıştırın."
            }
            Info "Masaüstü uygulaması hazır."
        }

        Step "Arayüz derlemesi" "build"
        . (Join-Path $system "scripts\web-build.ps1")
        $head = (git -C $system rev-parse HEAD).Trim()
        $active = Get-WebActive $system
        if ((Test-Path -LiteralPath (Join-Path $system "apps\web\$active\BUILD_ID")) -and (Get-WebStamp $system $active) -eq $head) {
            Info "Güncel; atlandı."
        }
        else {
            Info "Derleniyor (birkaç dakika sürebilir; ayrıntı: $logDir\web-build.log)..."
            Push-Location -LiteralPath $system
            try { Invoke-WebBuild $system $active (Join-Path $logDir "web-build.log"); Set-WebActive $system $active }
            finally { Pop-Location }
            Info "Tamam."
        }
    }

    # 6) Kısayol ve otomatik başlatma -------------------------------------------------------------------
    if (-not $NoShortcut -and -not $NoDeps) {
        Step "Başlat menüsü kısayolu" "shortcut"
        $code = Invoke-Native "powershell -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $system 'scripts\desktop-shortcut.ps1')`"" $system
        if ($code -ne 0) { Warn "Kısayol oluşturulamadı (kod $code)." }
        if ($Autostart -or (Confirm-Step "Mensyn Windows açılınca kendiliğinden başlasın mı?")) {
            $code = Invoke-Native "powershell -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $system 'scripts\autostart.ps1')`"" $system
            if ($code -ne 0) { Warn "Otomatik başlatma ayarlanamadı (kod $code)." }
        }
    }

    # 7) Claude girişi (Anthropic'in kendi akışı; Workspace giriş bilgisini görmez) ------------------------
    $signedIn = Test-Path (Join-Path $env:USERPROFILE ".claude\.credentials.json")
    if (-not $NoSignIn) {
        Step "Claude hesabıyla giriş" "signin"
        if ($signedIn) { Info "Bu bilgisayarda Claude girişi zaten yapılmış." }
        elseif ($interactive) {
            Info "Yeni bir pencere açılacak. Orada:"
            Info "  1. Tema seçin (Enter), giriş yöntemini seçin (Claude aboneliği ya da API anahtarı)."
            Info "  2. Açılan tarayıcıda kendi hesabınızla giriş yapıp izin verin."
            Info "  3. 'Bu klasöre güveniyor musunuz?' diye sorarsa Evet deyin."
            Info "  4. Claude hazır olunca pencereye /exit yazıp kapatın."
            Start-Process powershell.exe -ArgumentList @("-NoExit", "-Command", "Set-Location '$Root'; claude") -Wait
            $signedIn = Test-Path (Join-Path $env:USERPROFILE ".claude\.credentials.json")
            if (-not $signedIn) { Warn "Giriş görünmüyor. Sonra PowerShell'de 'cd $Root; claude' yazıp giriş yapabilirsiniz." }
        }
        else { Warn "Giriş yapılmamış. PowerShell'de 'cd $Root; claude' yazıp kendi hesabınızla giriş yapın." }
    }

    if ($Kind -eq "buro" -and $signedIn -and -not $NoSignIn) {
        Step "Excel, Word ve PDF becerileri" "skills"
        $a = Invoke-Native "claude plugin marketplace add anthropics/skills" $Root
        $b = Invoke-Native "claude plugin install document-skills@anthropic-agent-skills" $Root
        if ($a -ne 0 -or $b -ne 0) { Warn "Beceriler kurulamadı; kılavuzdaki 'Beceriler' adımıyla elle kurun." } else { Info "Kuruldu (xlsx, docx, pdf)." }
    }

    # 8) Başlat ---------------------------------------------------------------------------------------------
    $url = "http://127.0.0.1:$Port"
    if (-not $NoStart -and -not $NoDeps) {
        Step "Mensyn başlatılıyor" "start"
        $alive = $false
        try { $alive = [bool](Invoke-RestMethod -Uri "$url/api/saglik" -TimeoutSec 3).ok } catch { }
        if ($alive) { Info "Zaten çalışıyor: $url" }
        else {
            $code = Invoke-Native "powershell -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $system 'scripts\start.ps1')`"" $system
            if ($code -ne 0) { throw "Mensyn başlatılamadı (kod $code). Günlükler: $logDir" }
        }
        if (-not $NoApp) {
            $electron = Join-Path $system "node_modules\electron\dist\electron.exe"
            if (Test-Path -LiteralPath $electron) {
                Start-Process $electron -ArgumentList "`"$(Join-Path $system 'apps\desktop')`"" -WorkingDirectory $system
                Info "Masaüstü uygulaması açıldı."
            }
        }
    }

    Write-Log "Kurulum tamamlandı."
    if ($env:MENSYN_PROGRESS -eq "1") { Write-Host "##mensyn:done:$script:logFile" }
    Write-Host ""
    Write-Host "Kurulum tamamlandı." -ForegroundColor Green
    Write-Host "Uygulama: Başlat menüsünde 'Mensyn'. Tarayıcıdan: $url"
    Write-Host "Günlük: $script:logFile"
    exit 0
}
catch {
    $message = $_.Exception.Message
    Write-Log "HATA: $message"
    if ($env:MENSYN_PROGRESS -eq "1") { Write-Host "##mensyn:error:$message"; if ($script:logFile) { Write-Host "##mensyn:log:$script:logFile" } }
    Write-Host ""
    Write-Host "Kurulum tamamlanamadı: $message" -ForegroundColor Red
    Write-Host "Sorunu giderip aynı komutu tekrar çalıştırın; yapılmış adımlar atlanır."
    if ($script:logFile) { Write-Host "Günlük: $script:logFile" }
    exit 1
}
