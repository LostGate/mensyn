# Mensyn masaüstü uygulaması için Başlat menüsü kısayolu oluşturur (Direktör onayıyla çalıştırılır).
# Kısayol Electron'u apps\desktop ile açar; uygulama servis kapalıysa kendisi başlatır.
# Kısayola uygulama kimliği (AUMID "Mensyn", shortcut.cjs ile aynı) da yazılır: görev çubuğuna
# sabitlenince pencere ayrı bir Electron simgesine düşmez, bildirim şeridi görünür.
#
# Kullanım:
#   powershell -ExecutionPolicy Bypass -File scripts\desktop-shortcut.ps1           # oluştur/güncelle
#   powershell -ExecutionPolicy Bypass -File scripts\desktop-shortcut.ps1 -Kaldir   # kaldır
#   -Yol <dosya.lnk>: Başlat menüsü yerine verilen yola yazar (deneme için)

param([Alias('Kaldir')][switch]$Remove, [Alias('Yol')][string]$Path)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$programs = [Environment]::GetFolderPath("Programs")
$link = if ($Path) { [IO.Path]::GetFullPath($Path) } else { Join-Path $programs "Mensyn.lnk" }
# Ad değişiminden önceki kısayol (Workspace → Mensyn); yalnız bu uygulamayı açıyorsa kaldırılır.
$legacyLink = Join-Path $programs "Workspace.lnk"
function Test-OwnShortcut([string]$file) {
    if (-not (Test-Path $file)) { return $false }
    $l = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
    # Yalnız bu kurulumunki: aynı makinedeki başka bir kurulumun (ör. eski Workspace) kısayoluna dokunulmaz.
    return $l.TargetPath -like "$root\*\electron.exe" -and $l.Arguments -match 'apps\\desktop\\?"?\s*$'
}

if ($Remove) {
    if (Test-Path $link) { Remove-Item $link -Confirm:$false }
    if (-not $Path -and (Test-OwnShortcut $legacyLink)) { Remove-Item $legacyLink -Confirm:$false }
    Write-Host "Kısayol kaldırıldı."
    exit 0
}

$electron = Join-Path $root "node_modules\electron\dist\electron.exe"
if (-not (Test-Path $electron)) { throw "Electron bulunamadı: $electron (npm install çalıştırın)." }

$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($link)
$s.TargetPath = $electron
$s.Arguments = "`"$(Join-Path $root 'apps\desktop')`""
$s.WorkingDirectory = $root
$s.IconLocation = (Join-Path $root "apps\desktop\workspace.ico")
$s.Description = "Mensyn — yapay zekâ ekibi"
$s.Save()
if (-not $Path -and (Test-OwnShortcut $legacyLink)) { Remove-Item $legacyLink -Confirm:$false }

# WScript.Shell AUMID yazamaz; kısayolun özellik deposuna (IPropertyStore) doğrudan yazılır.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class KisayolKimligi {
  [StructLayout(LayoutKind.Sequential, Pack = 4)]
  public struct PropertyKey { public Guid fmtid; public uint pid; }
  [StructLayout(LayoutKind.Explicit)]
  public struct PropVariant {
    [FieldOffset(0)] public ushort vt;
    [FieldOffset(8)] public IntPtr p;
    [FieldOffset(16)] public IntPtr p2;
  }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    void GetCount(out uint c);
    void GetAt(uint i, out PropertyKey k);
    void GetValue(ref PropertyKey k, out PropVariant v);
    void SetValue(ref PropertyKey k, ref PropVariant v);
    void Commit();
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHGetPropertyStoreFromParsingName(string path, IntPtr bc, int flags, ref Guid iid, out IPropertyStore ps);
  public static void Yaz(string yol, string kimlik) {
    Guid iid = typeof(IPropertyStore).GUID;
    IPropertyStore ps;
    SHGetPropertyStoreFromParsingName(yol, IntPtr.Zero, 2 /* GPS_READWRITE */, ref iid, out ps);
    try {
      PropertyKey k = new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
      PropVariant v = new PropVariant { vt = 31 /* VT_LPWSTR */, p = Marshal.StringToCoTaskMemUni(kimlik) };
      try { ps.SetValue(ref k, ref v); ps.Commit(); } finally { Marshal.FreeCoTaskMem(v.p); }
    } finally { Marshal.ReleaseComObject(ps); }
  }
}
"@
$identity = "Mensyn"
[KisayolKimligi]::Yaz($link, $identity)
$readBack = (New-Object -ComObject Shell.Application).Namespace((Split-Path $link)).ParseName((Split-Path $link -Leaf)).ExtendedProperty("System.AppUserModel.ID")
if ($readBack -ne $identity) { throw "Kısayola uygulama kimliği yazılamadı (okunan: '$readBack')." }
Write-Host "Kısayol oluşturuldu: $link (uygulama kimliği: $identity)"
