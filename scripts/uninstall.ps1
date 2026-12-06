# Mensyn kullanıcı kurulumunu kaldırır (Ayarlar > Uygulamalar > Mensyn > Kaldır bunu çağırır).
# Silinen: çekirdek (<kök>\core: sürüm klasörleri + yalın klon), `system` bağlantısı, Başlat menüsü
# kısayolu, otomatik başlatma kaydı, Programlar kaydı. Silinmeyen: <kök>\data ve <kök>\projects.
# Geliştirici kurulumunda (`system` gerçek klasör) hiçbir şeyi silmez.
#
# Kaldırıcı exe değil bu betik: yükleyicinin imzasız kaldırıcısını (unins000.exe) Akıllı Uygulama Denetimi
# engelliyor (2026-12-07); Programlar kaydı Microsoft imzalı powershell.exe ile bu betiği açar.
#
#   powershell -ExecutionPolicy Bypass -File uninstall.ps1 -Root C:\Mensyn [-Interactive]
#   -Lang tr|en: iletilerin dili (yükleyici kendi seçtiği dili verir; yoksa Windows arayüz dili)
#   -Interactive: onay sorusu, ilerleme penceresi ve bitiş iletisi (Programlar'dan kaldırırken)
param(
    [Parameter(Mandatory = $true)][string]$Root,
    [switch]$Interactive,
    [ValidateSet("", "tr", "en")][string]$Lang = ""
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Root = [IO.Path]::GetFullPath($Root).TrimEnd("\")
$system = Join-Path $Root "system"
$core = Join-Path $Root "core"
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Mensyn"
$tr = if ($Lang) { $Lang -eq "tr" } else { (Get-UICulture).TwoLetterISOLanguageName -eq "tr" }
$text = if ($tr) {
    @{
        Title = "Mensyn'i kaldır"
        Confirm = "Mensyn bu bilgisayardan kaldırılsın mı?`n`nProjeleriniz ve verileriniz (data ve projects klasörleri) silinmez."
        Working = "Mensyn kaldırılıyor..."
        Done = "Mensyn kaldırıldı.`n`nProjeleriniz ve verileriniz duruyor:`n{0}`n{1}"
        Partial = "Mensyn kaldırıldı, ancak bazı dosyalar silinemedi (açık bir dosya olabilir):`n{0}`n`nBu klasörü elle silebilirsiniz. Projeleriniz ve verileriniz duruyor."
        Developer = "Bu bir geliştirici kurulumu; kaldırma yalnız Mensyn-Setup.exe ile kurulanlar içindir. Hiçbir şey silinmedi."
    }
}
else {
    @{
        Title = "Uninstall Mensyn"
        Confirm = "Remove Mensyn from this computer?`n`nYour projects and data (the data and projects folders) are kept."
        Working = "Removing Mensyn..."
        Done = "Mensyn was removed.`n`nYour projects and data are still here:`n{0}`n{1}"
        Partial = "Mensyn was removed, but some files could not be deleted (a file may be open):`n{0}`n`nYou can delete this folder by hand. Your projects and data are kept."
        Developer = "This is a developer install; uninstall is only for installs made with Mensyn-Setup.exe. Nothing was removed."
    }
}

$logDir = Join-Path $Root "data\logs"
$log = $null
if (Test-Path -LiteralPath (Join-Path $Root "data")) {
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $log = Join-Path $logDir "uninstall-$(Get-Date -Format 'yyyyMMdd-HHmmss').log"
}
function Say([string]$t) {
    Write-Host $t
    if ($log) { Add-Content -LiteralPath $log -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $t" -Encoding UTF8 }
}
function Test-Junction([string]$p) {
    (Test-Path -LiteralPath $p) -and [bool]((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)
}
function Test-UnderRoot([string]$p) { $p -and ($p.StartsWith("$Root\", [StringComparison]::OrdinalIgnoreCase)) }

$form = $null
if ($Interactive) { Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::EnableVisualStyles() }
function Show-Message([string]$message, [string]$icon = "Information") {
    if ($Interactive) { [void][System.Windows.Forms.MessageBox]::Show($message, $text.Title, "OK", $icon) }
}
function Pump { if ($form) { [System.Windows.Forms.Application]::DoEvents() } }
# Uzun komut (çekirdeği silmek) pencere donmadan: ayrı süreçte, beklerken arayüz işlenir.
function Invoke-Quiet([string]$commandLine) {
    $p = Start-Process cmd.exe -ArgumentList @("/d", "/c", $commandLine) -WindowStyle Hidden -PassThru
    while (-not $p.WaitForExit(100)) { Pump }
}

if ((Test-Path -LiteralPath $system) -and -not (Test-Junction $system)) {
    Say "Geliştirici kurulumu ($system gerçek klasör): kaldırma yalnız kullanıcı kurulumu içindir, hiçbir şey silinmedi."
    Show-Message $text.Developer
    exit 0
}
if ($Interactive) {
    $answer = [System.Windows.Forms.MessageBox]::Show($text.Confirm, $text.Title, "YesNo", "Question")
    if ($answer -ne "Yes") { exit 1 }
    $form = New-Object System.Windows.Forms.Form
    $form.Text = $text.Title
    $form.FormBorderStyle = "FixedDialog"; $form.MaximizeBox = $false; $form.MinimizeBox = $false
    $form.StartPosition = "CenterScreen"; $form.ClientSize = New-Object System.Drawing.Size(380, 96)
    $form.Font = New-Object System.Drawing.Font("Segoe UI", 9)
    $label = New-Object System.Windows.Forms.Label
    $label.Text = $text.Working; $label.AutoSize = $true; $label.Location = New-Object System.Drawing.Point(20, 20)
    $bar = New-Object System.Windows.Forms.ProgressBar
    $bar.Style = "Marquee"; $bar.MarqueeAnimationSpeed = 30
    $bar.Location = New-Object System.Drawing.Point(20, 52); $bar.Size = New-Object System.Drawing.Size(340, 18)
    $form.Controls.AddRange(@($label, $bar))
    $icon = Join-Path $Root "uninstall\mensyn.ico"
    if (Test-Path -LiteralPath $icon) { $form.Icon = New-Object System.Drawing.Icon($icon) }
    $form.Show(); Pump
}

# Yanlış kökte silmesin: çekirdek bir Mensyn çekirdeği olmalı.
$isCore = (Test-Path -LiteralPath (Join-Path $core "repo.git")) -or (Test-Path -LiteralPath (Join-Path $core "versions.json"))
Say "Mensyn kaldırılıyor: $Root (veri ve projeler kalır)"

# 1) Çalışan Mensyn: servisler (stop.ps1) ve bu kökten açılmış süreçler (masaüstü uygulaması, node).
$scripts = Join-Path $system "scripts"
if (Test-Path -LiteralPath (Join-Path $scripts "stop.ps1")) {
    Invoke-Quiet "powershell -NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $scripts 'stop.ps1')`" >nul 2>&1"
    Say "Servisler durduruldu."
}
$prefixes = @("$core\", "$system\")
$own = Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $p = $_.Path; $p -and ($prefixes | Where-Object { $p.StartsWith($_, [StringComparison]::OrdinalIgnoreCase) })
}
foreach ($proc in $own) {
    Say "Kapatılıyor: $($proc.ProcessName) ($($proc.Id))"
    Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
}
Pump

# 2) Kısayol ve otomatik başlatma: yalnız BU kökü gösteriyorsa (aynı makinedeki başka Mensyn kurulumu
#    aynı adları kullanır; desktop-shortcut/autostart -Kaldir kökü sormadan siler).
$link = Join-Path ([Environment]::GetFolderPath("Programs")) "Mensyn.lnk"
if (Test-Path -LiteralPath $link) {
    $target = (New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath
    if (Test-UnderRoot $target) { Remove-Item -LiteralPath $link -Force; Say "Başlat menüsü kısayolu kaldırıldı." }
    else { Say "Başlat menüsü kısayolu başka bir kurulumun ($target); dokunulmadı." }
}
foreach ($task in @(Get-ScheduledTask -TaskName "Workspace" -ErrorAction SilentlyContinue)) {
    if ($task.Actions | Where-Object { (Test-UnderRoot $_.WorkingDirectory) -or ($_.Arguments -and $_.Arguments.IndexOf("$Root\", [StringComparison]::OrdinalIgnoreCase) -ge 0) }) {
        Unregister-ScheduledTask -TaskName $task.TaskName -Confirm:$false
        Say "Otomatik başlatma kaldırıldı."
    }
}

# 3) `system` bağlantısı (yalnız bağlantının kendisi; hedefi aşağıda çekirdekle gider).
if (Test-Junction $system) {
    [IO.Directory]::Delete($system)
    Say "Bağlantı kaldırıldı: $system"
}

# 4) Çekirdek: salt okunur öznitelik kalkar, sonra silinir (uzun node_modules yolları için robocopy ile boşaltılır).
$leftover = $false
if ($isCore -and (Test-Path -LiteralPath $core)) {
    Invoke-Quiet "attrib -r -h -s `"$core\*`" /s /d >nul 2>&1"
    Invoke-Quiet "rmdir /s /q `"$core`" >nul 2>&1"
    if (Test-Path -LiteralPath $core) {
        $empty = Join-Path $env:TEMP "mensyn-empty-$PID"
        New-Item -ItemType Directory -Force -Path $empty | Out-Null
        Invoke-Quiet "robocopy `"$empty`" `"$core`" /MIR /NFL /NDL /NJH /NJS /NP >nul 2>&1"
        Remove-Item -LiteralPath $empty -Force
        Invoke-Quiet "rmdir /s /q `"$core`" >nul 2>&1"
    }
    $leftover = Test-Path -LiteralPath $core
    if ($leftover) { Say "! Çekirdek tamamen silinemedi: $core (açık bir dosya olabilir; elle silebilirsiniz)." }
    else { Say "Çekirdek silindi: $core" }
}

# 5) Programlar kaydı (yalnız bu kökünki) ve kaldırıcının kendi klasörü (betik bitince).
if (Test-Path $uninstallKey) {
    $location = (Get-ItemProperty $uninstallKey -ErrorAction SilentlyContinue).InstallLocation
    if ($location -and ([IO.Path]::GetFullPath($location).TrimEnd("\") -ieq $Root)) {
        Remove-Item $uninstallKey -Recurse -Force
        Say "Programlar kaydı kaldırıldı."
    }
}
$uninstallDir = Join-Path $Root "uninstall"
if ($PSCommandPath -and (Split-Path -Parent $PSCommandPath) -ieq $uninstallDir) {
    Start-Process cmd.exe -ArgumentList @("/d", "/c", "ping -n 3 127.0.0.1 >nul & rmdir /s /q `"$uninstallDir`"") -WindowStyle Hidden
}

$data = Join-Path $Root "data"
$projects = Join-Path $Root "projects"
Say "Kaldırma tamamlandı. Verileriniz ve projeleriniz duruyor: $data · $projects"
if ($form) { $form.Close() }
if ($leftover) { Show-Message ($text.Partial -f $core) "Warning" } else { Show-Message ($text.Done -f $data, $projects) }
exit 0
