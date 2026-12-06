# Masaüstündeki görünür üst düzey pencereleri listeler: "hwnd|pid|süreç|başlık" (test ve teşhis için).
# Konsol pencereleri Windows Terminal'e devredildiyse pencere WindowsTerminal sürecine aittir.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class GorunurPencere {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static List<string> Liste() {
    var r = new List<string>();
    EnumWindows((h, l) => {
      if (IsWindowVisible(h)) {
        uint p; GetWindowThreadProcessId(h, out p);
        var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
        r.Add(h.ToInt64() + "|" + p + "|" + sb.ToString().Replace("|", "/"));
      }
      return true;
    }, IntPtr.Zero);
    return r;
  }
}
"@
foreach ($line in [GorunurPencere]::Liste()) {
    $part = $line -split '\|', 3
    $name = (Get-Process -Id ([int]$part[1]) -ErrorAction SilentlyContinue).ProcessName
    "$($part[0])|$($part[1])|$name|$($part[2])"
}
