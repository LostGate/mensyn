# Workspace'i Windows oturumu açılınca otomatik başlatan Görev Zamanlayıcı kaydı (PLAN 9.8).
# Kalıcı sistem yapılandırmasıdır; Direktör onayıyla çalıştırılır. Yönetici yetkisi gerekmez
# (yalnızca geçerli kullanıcı için, kullanıcı oturumunda çalışır).
#
# Kullanım:
#   powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1          # kaydet / güncelle
#   powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1 -Durum   # durumu göster
#   powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1 -Kaldir  # kaydı sil

param(
    [Alias('Kaldir')][switch]$Remove,
    [Alias('Durum')][switch]$Status
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$taskName = "Workspace"
$root = Split-Path -Parent $PSScriptRoot
$script = Join-Path $root "scripts\start.ps1"

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue

if ($Status) {
    if (-not $existing) { Write-Host "Otomatik başlatma kayıtlı değil."; exit 0 }
    $info = Get-ScheduledTaskInfo -TaskName $taskName
    Write-Host "Kayıtlı: $taskName ($($existing.State))"
    Write-Host "Son çalışma: $($info.LastRunTime)  sonuç: $($info.LastTaskResult)"
    exit 0
}

if ($Remove) {
    if ($existing) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        Write-Host "Otomatik başlatma kaldırıldı."
    }
    else {
        Write-Host "Otomatik başlatma zaten kayıtlı değil."
    }
    exit 0
}

$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Sessiz" `
    -WorkingDirectory $root
# Oturum açıldıktan 30 sn sonra: ağ ve diskler hazır olsun.
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$trigger.Delay = "PT30S"
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) `
    -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
    -Settings $settings -Principal $principal `
    -Description "Mensyn koordinatör ve web arayüzünü oturum açılışında başlatır (scripts\start.ps1)." `
    -Force | Out-Null

Write-Host "Otomatik başlatma kaydedildi: oturum açıldıktan 30 sn sonra Mensyn başlar."
Write-Host "Kaldırmak için: powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1 -Kaldir"
