# Lists processes that touch the given folders, for the language switch (#144) before it renames them.
# A process is listed when its exe, its current directory, a loaded module (DLL or native .node addon) or its
# command line is under one of the folders. The caller itself and its ancestors are left out.
# Output: JSON array; each row also carries the process's ancestors so the caller can tell whose it is.
# Not covered: plain open file handles (indexer, Defender, an editor holding one file) — the rename retry and
# the failure message cover those.
#
#   powershell -NoProfile -Command "& scripts\folder-holders.ps1 -Folder '<kök>\system','<kök>\projects'"
param(
    [Parameter(Mandatory = $true)][string[]]$Folder,
    [int[]]$Exclude = @()
)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = "Stop"

if (-not ("FolderHolders.ProcCwd" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
namespace FolderHolders {
  public static class ProcCwd {
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool IsWow64Process(IntPtr h, out bool wow);
    [DllImport("kernel32.dll")] static extern bool ReadProcessMemory(IntPtr h, IntPtr addr, byte[] buf, IntPtr size, out IntPtr read);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h, int cls, IntPtr[] info, int len, out int ret);

    static bool Read(IntPtr h, IntPtr addr, byte[] buf) {
      IntPtr n;
      return ReadProcessMemory(h, addr, buf, (IntPtr)buf.Length, out n) && (long)n == buf.Length;
    }

    // Current directory from PEB -> ProcessParameters -> CurrentDirectory.DosPath (x64 layout).
    // null when the process cannot be opened or is 32-bit.
    public static string Get(int pid) {
      if (IntPtr.Size != 8) return null;
      IntPtr h = OpenProcess(0x0410, false, pid); // QUERY_INFORMATION | VM_READ
      if (h == IntPtr.Zero) return null;
      try {
        bool wow;
        if (IsWow64Process(h, out wow) && wow) return null;
        IntPtr[] pbi = new IntPtr[6];
        int ret;
        if (NtQueryInformationProcess(h, 0, pbi, IntPtr.Size * 6, out ret) != 0 || pbi[1] == IntPtr.Zero) return null;
        byte[] p = new byte[8];
        if (!Read(h, pbi[1] + 0x20, p)) return null;
        IntPtr pp = (IntPtr)BitConverter.ToInt64(p, 0);
        if (pp == IntPtr.Zero) return null;
        byte[] us = new byte[16];
        if (!Read(h, pp + 0x38, us)) return null;
        int len = BitConverter.ToUInt16(us, 0);
        IntPtr buf = (IntPtr)BitConverter.ToInt64(us, 8);
        if (len == 0 || len > 4096 || buf == IntPtr.Zero) return null;
        byte[] s = new byte[len];
        if (!Read(h, buf, s)) return null;
        return Encoding.Unicode.GetString(s);
      } finally {
        CloseHandle(h);
      }
    }
  }
}
"@
}

$dirs = @($Folder | Where-Object { $_ } | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd("\").ToLowerInvariant() })

function Get-UnderDir([string]$path) {
    if (-not $path) { return $null }
    $q = $path.Replace("/", "\").TrimEnd("\").ToLowerInvariant()
    if ($q.StartsWith("\\?\")) { $q = $q.Substring(4) }
    foreach ($d in $dirs) { if ($q -eq $d -or $q.StartsWith("$d\")) { return $d } }
    return $null
}

function Get-MentionedDir([string]$cmd) {
    if (-not $cmd) { return $null }
    $q = $cmd.Replace("/", "\").ToLowerInvariant()
    foreach ($d in $dirs) {
        $i = $q.IndexOf($d)
        while ($i -ge 0) {
            $end = $i + $d.Length
            if ($end -ge $q.Length -or "\`"' ".Contains([string]$q[$end])) { return $d }
            $i = $q.IndexOf($d, $i + 1)
        }
    }
    return $null
}

$all = @{}
foreach ($p in Get-CimInstance Win32_Process) { $all[[int]$p.ProcessId] = $p }

function Get-Ancestors([int]$procId) {
    $out = @()
    $cur = $all[$procId]
    while ($cur -and $out.Count -lt 20) {
        $up = $all[[int]$cur.ParentProcessId]
        # A parent counts only if it started before the child (a dead parent's PID may have been reused).
        if (-not $up -or $up.CreationDate -gt $cur.CreationDate -or $up.ProcessId -eq $cur.ProcessId) { break }
        $out += $up
        $cur = $up
    }
    return $out
}

$skip = @{}
foreach ($x in @($PID) + $Exclude) {
    $skip[[int]$x] = $true
    foreach ($a in Get-Ancestors $x) { $skip[[int]$a.ProcessId] = $true }
}

$rows = @()
foreach ($p in $all.Values) {
    $procId = [int]$p.ProcessId
    if ($procId -le 4 -or $skip[$procId]) { continue }
    $reasons = @()
    $dir = $null
    $cwd = $null
    $module = $null
    if ($d = Get-UnderDir $p.ExecutablePath) { $reasons += "exe"; $dir = $d }
    try { $cwd = [FolderHolders.ProcCwd]::Get($procId) } catch { $cwd = $null }
    if ($d = Get-UnderDir $cwd) { $reasons += "cwd"; if (-not $dir) { $dir = $d } }
    if (-not $reasons.Count) {
        try {
            $gp = Get-Process -Id $procId -ErrorAction Stop
            foreach ($m in $gp.Modules) {
                if ($d = Get-UnderDir $m.FileName) { $reasons += "module"; $module = $m.FileName; $dir = $d; break }
            }
        } catch { }
    }
    if ($d = Get-MentionedDir $p.CommandLine) { $reasons += "cmd"; if (-not $dir) { $dir = $d } }
    if (-not $reasons.Count) { continue }
    $cmd = "$($p.CommandLine)"
    $rows += [pscustomobject]@{
        pid       = $procId
        name      = "$($p.Name)"
        exe       = "$($p.ExecutablePath)"
        cwd       = $cwd
        module    = $module
        cmd       = $cmd.Substring(0, [Math]::Min(300, $cmd.Length))
        reasons   = @($reasons)
        folder    = $dir
        started   = $p.CreationDate.ToString("s")
        ancestors = @(Get-Ancestors $procId | ForEach-Object {
                $cmdLine = "$($_.CommandLine)"
                [pscustomobject]@{ pid = [int]$_.ProcessId; name = "$($_.Name)"; exe = "$($_.ExecutablePath)"; cmd = $cmdLine.Substring(0, [Math]::Min(300, $cmdLine.Length)) }
            })
    }
}
ConvertTo-Json -InputObject @($rows) -Depth 4 -Compress
