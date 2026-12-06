# Bağlantı (junction) hedefini tek adımda değiştirir: var olan bağlantının yeniden yönlendirme verisi
# yerinde yazılır (FSCTL_SET_REPARSE_POINT). Silip yeniden oluşturmanın aksine arada bağlantının
# olmadığı bir an yoktur; elektrik kesilirse bağlantı ya eski ya yeni hedefi gösterir (NTFS günlüğü).
# Bağlantı yoksa oluşturulur. Hedefte açık dosyası olan süreçler etkilenmez (gerçek yolu tutarlar).
#
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts\set-junction.ps1 -Path <bağlantı> -Target <klasör>
# Çıkış: 0 tamam, 1 hata (bağlantı değişmedi).

param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$Target
)

$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class MensynJunction {
    const uint GENERIC_WRITE = 0x40000000;
    const uint FILE_SHARE_ALL = 0x7;
    const uint OPEN_EXISTING = 3;
    const uint FILE_FLAG_BACKUP_SEMANTICS = 0x02000000;
    const uint FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000;
    const uint FSCTL_SET_REPARSE_POINT = 0x000900A4;
    const uint IO_REPARSE_TAG_MOUNT_POINT = 0xA0000003;

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr sec,
        uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inBuf, int inSize,
        IntPtr outBuf, int outSize, out int returned, IntPtr overlapped);

    public static void Set(string link, string target) {
        string full = Path.GetFullPath(target).TrimEnd('\\');
        string subst = @"\??\" + full;
        byte[] s = Encoding.Unicode.GetBytes(subst);
        byte[] p = Encoding.Unicode.GetBytes(full);
        // MountPointReparseBuffer: 4 x ushort başlık + yol tamponu (her ad sonunda 2 bayt boş)
        int pathBuf = s.Length + 2 + p.Length + 2;
        int dataLen = 8 + pathBuf;
        byte[] buf = new byte[8 + dataLen];
        BitConverter.GetBytes(IO_REPARSE_TAG_MOUNT_POINT).CopyTo(buf, 0);
        BitConverter.GetBytes((ushort)dataLen).CopyTo(buf, 4);
        BitConverter.GetBytes((ushort)0).CopyTo(buf, 8);                 // SubstituteNameOffset
        BitConverter.GetBytes((ushort)s.Length).CopyTo(buf, 10);         // SubstituteNameLength
        BitConverter.GetBytes((ushort)(s.Length + 2)).CopyTo(buf, 12);   // PrintNameOffset
        BitConverter.GetBytes((ushort)p.Length).CopyTo(buf, 14);         // PrintNameLength
        s.CopyTo(buf, 16);
        p.CopyTo(buf, 16 + s.Length + 2);
        using (SafeFileHandle h = CreateFileW(link, GENERIC_WRITE, FILE_SHARE_ALL, IntPtr.Zero,
                OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, IntPtr.Zero)) {
            if (h.IsInvalid) throw new IOException("open failed: " + Marshal.GetLastWin32Error());
            int ret;
            if (!DeviceIoControl(h, FSCTL_SET_REPARSE_POINT, buf, buf.Length, IntPtr.Zero, 0, out ret, IntPtr.Zero))
                throw new IOException("FSCTL_SET_REPARSE_POINT failed: " + Marshal.GetLastWin32Error());
        }
    }
}
'@

try {
    $full = [System.IO.Path]::GetFullPath($Target)
    if (-not (Test-Path -LiteralPath $full -PathType Container)) { throw "hedef klasör yok: $full" }
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if (-not $item) {
        # İlk kurulum: boş klasör + yeniden yönlendirme verisi (mklink /J ile aynı sonuç).
        New-Item -ItemType Directory -Path $Path | Out-Null
    }
    elseif (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "bağlantı değil, gerçek klasör: $Path (dokunulmadı)"
    }
    [MensynJunction]::Set([System.IO.Path]::GetFullPath($Path), $full)
    exit 0
}
catch {
    [Console]::Error.WriteLine("set-junction: $($_.Exception.Message)")
    exit 1
}
