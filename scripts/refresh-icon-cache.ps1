# Logo değişince Windows'un eski simgeyi göstermesini bitirir (kullanıcı düzeyi, yönetici gerekmez).
# Kısayollar aynı dosyayı gösterdiği için (apps\desktop\workspace.ico) Explorer önbellekteki eski
# resmi kullanmaya devam edebilir; ie4uinit -show simge önbelleğini yeniler, Explorer'ı kapatmaz.
# ie4uinit tek başına yetmeyebiliyor (2026-10-23: masaüstü hâlâ eski logoyu çiziyordu); ardından
# Workspace kısayolları için SHCNE_UPDATEITEM ve genel SHCNE_ASSOCCHANGED bildirimi gönderilir.
# Açık Workspace penceresi simgeyi kendisi yeniler (main.cjs simgeyiIzle); bu betik kısayollar içindir.
#   powershell -ExecutionPolicy Bypass -File scripts\refresh-icon-cache.ps1
$ErrorActionPreference = "Stop"
$ie4 = Join-Path $env:WINDIR "System32\ie4uinit.exe"
if (-not (Test-Path $ie4)) { throw "ie4uinit.exe bulunamadı" }
Start-Process $ie4 -ArgumentList "-show" -Wait -NoNewWindow

Add-Type -Namespace Simge -Name Kabuk -MemberDefinition @'
[DllImport("shell32.dll", CharSet = CharSet.Unicode)]
public static extern void SHChangeNotify(int olay, uint bayrak, string yol1, IntPtr yol2);
'@
$SHCNE_UPDATEITEM = 0x00002000
$SHCNE_ASSOCCHANGED = 0x08000000
$SHCNF_PATHW = 0x0005

$shortcuts = @(
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Mensyn.lnk"),
  (Join-Path ([Environment]::GetFolderPath("Programs")) "Mensyn.lnk"),
  # ad değişiminden önceki kısayol adı (uygulama ilk açılışta taşır)
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Workspace.lnk"),
  (Join-Path ([Environment]::GetFolderPath("Programs")) "Workspace.lnk")
) | Where-Object { Test-Path -LiteralPath $_ }
foreach ($k in $shortcuts) { [Simge.Kabuk]::SHChangeNotify($SHCNE_UPDATEITEM, $SHCNF_PATHW, $k, [IntPtr]::Zero) }
[Simge.Kabuk]::SHChangeNotify($SHCNE_ASSOCCHANGED, 0, $null, [IntPtr]::Zero)

Write-Output "Simge önbelleği yenilendi ($($shortcuts.Count) kısayol bildirildi)."
