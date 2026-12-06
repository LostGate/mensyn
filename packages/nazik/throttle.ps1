# nazik yardımcısı: uzun yaşayan PowerShell süreci, stdin'den satır satır komut alır,
# her komuta tek satır JSON döner. Node (throttle.mjs) her kontrol için yeni
# PowerShell açmasın diye tek süreçtir. Komut sözcükleri İngilizce; eski Türkçe sözcükler takma ad olarak
# çalışır (sicaklik, olcum, bagla, ata, isler, basla, kullanim), açık kalan eski istemciler bozulmasın.
#   probe                 → ön plandaki tam ekran pencere, kullanıcı boşta süresi, oyun süreçleri
#   tree <pid>            → pid ve tüm alt süreçleri (ölü üstlü olup iş nesnemizde kalanlar dahil)
#   suspend <pid,pid,..>  → süreçleri dondurur (NtSuspendProcess)
#   resume <pid,pid,..>   → süreçleri sürdürür (NtResumeProcess)
#   limit <yuzde> <pid,..> → kapasite modu: affinity çekirdeklerin yüzdesi, Idle öncelik, Job Object
#                            CPU sert sınırı (%yuzde); alt süreçler işe ve affinity'ye kendiliğinden girer
#   unlimit <pid,..>      → tam affinity, BelowNormal, iş sınırı kapalı
#   info <pid,..>         → affinity maskesi ve öncelik sınıfı (test/durum için)
#   attach <pid,..>       → süreçleri iş nesnesine bağlar (KILL_ON_JOB_CLOSE: yardımcı kapanınca iş ağacı kapanır);
#                            failed: bağlanamayan PID'ler
#   ancestry <pid>        → pid'den yukarı ata zinciri (pid, ppid, komut satırı)
#   jobs                  → çalışan `throttle run` (eski `nazik calistir`) süreçleri
#   starttime <pid,..>    → süreç başlangıç zamanları (ms; PID yeniden kullanımını ayırt etmek için)
#   usage <pid,..>        → süreç başına toplam CPU (ms) ve yazılan bayt (dosya, boru, konsol): boşta iş tespiti
#   temperature           → CPU sıcaklığı (c, kaynak)
#   measure               → CPU kullanımı (y %, yoksa ham sayaç u, b) ve CPU sıcaklığı (c, kaynak): başlık göstergesi
#   qos <pid,..>          → süreçlerin güç kısıtlaması (yuksek | eco | varsayilan): test/durum için
# Güç kısıtlaması (EcoQoS, 2026-12-04): Windows 11 penceresiz arka plan süreçlerini verimlilik çekirdeklerine
# sıkıştırıyor; ekip yoğunken 4 E-çekirdek %100'de, P-çekirdekleri boştayken tsc/npm "Ready" iş parçacığıyla
# dakikalarca CPU alamıyordu (askı sanıldı). İş nesnesindeki her süreç (ve nazik ile bu yardımcı) yüksek
# QoS'a alınır; kapasite kipinde de (eco'da sınırlı iş doymuş E-çekirdeklerde aç kalıyordu; oyunu affinity,
# Idle ve sert sınır korur). Çocuklar devralmadığı için arka plan zamanlayıcısı iş nesnesi üyelerini
# 500 ms'de bir tarar (WMI'siz, ucuz).
# Yalnız çağıranın verdiği PID'lere dokunur; kendisi süreç kapatmaz (iş nesnesi kapanınca Windows kapatır).
param([int]$UstPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class NazikWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO lii);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
  [DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);
  [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct POWER_THROTTLING { public uint Version; public uint ControlMask; public uint StateMask; }
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetProcessInformation(IntPtr h, int cls, ref POWER_THROTTLING info, uint len);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetProcessInformation(IntPtr h, int cls, ref POWER_THROTTLING info, uint len);
  // ProcessPowerThrottling (4), EXECUTION_SPEED (1) denetimde, durum 0 → yüksek QoS (P-çekirdeğe de çıkar).
  // 0: ok; diğer: Win32 hata / açılamadı (-1)
  public static int Qos(int pid) {
    IntPtr h = OpenProcess(0x0200, false, pid); // PROCESS_SET_INFORMATION
    if (h == IntPtr.Zero) return -1;
    try {
      var p = new POWER_THROTTLING { Version = 1, ControlMask = 1, StateMask = 0 };
      return SetProcessInformation(h, 4, ref p, 12) ? 0 : Marshal.GetLastWin32Error();
    } finally { CloseHandle(h); }
  }
  public static string QosOku(int pid) {
    IntPtr h = OpenProcess(0x1000, false, pid); // QUERY_LIMITED_INFORMATION
    if (h == IntPtr.Zero) return null;
    try {
      var p = new POWER_THROTTLING { Version = 1 };
      if (!GetProcessInformation(h, 4, ref p, 12)) return null;
      if ((p.ControlMask & 1) == 0) return "varsayilan";
      return (p.StateMask & 1) != 0 ? "eco" : "yuksek";
    } finally { CloseHandle(h); }
  }
  static readonly object kilit = new object();
  static System.Threading.Timer qosZaman;
  static System.Collections.Generic.HashSet<int> qosVerilen = new System.Collections.Generic.HashSet<int>();
  // İş nesnesi üyelerine yüksek QoS; yalnız yeni süreçlere dokunur.
  public static void QosTur() {
    lock (kilit) {
      var yeni = new System.Collections.Generic.HashSet<int>();
      foreach (int pid in JobPidsKilitsiz()) if (qosVerilen.Contains(pid) || Qos(pid) == 0) yeni.Add(pid);
      qosVerilen = yeni;
    }
  }
  public static void QosBaslat(int ms) {
    if (qosZaman != null) return;
    qosZaman = new System.Threading.Timer(_ => { try { QosTur(); } catch { } }, null, ms, ms);
  }
  [StructLayout(LayoutKind.Sequential)] public struct CPU_RATE { public uint ControlFlags; public uint CpuRate; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern IntPtr CreateJobObject(IntPtr a, string name);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetInformationJobObject(IntPtr job, int cls, ref CPU_RATE info, uint len);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
  [StructLayout(LayoutKind.Sequential)] public struct BASIC_LIMIT {
    public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit; public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize; public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit;
    public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass; }
  [StructLayout(LayoutKind.Sequential)] public struct IO_COUNTERS { public ulong a, b, c, d, e, f; }
  [StructLayout(LayoutKind.Sequential)] public struct EXT_LIMIT {
    public BASIC_LIMIT Basic; public IO_COUNTERS Io; public UIntPtr ProcessMemoryLimit; public UIntPtr JobMemoryLimit;
    public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed; }
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetInformationJobObject(IntPtr job, int cls, ref EXT_LIMIT info, uint len);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool IsProcessInJob(IntPtr proc, IntPtr job, out bool result);
  // İş nesneleri: yardımcı yaşadıkça açık. KILL_ON_JOB_CLOSE: yardımcı kapanınca (nazik öldü ya da
  // durduruldu → stdin kapanır) işteki tüm süreçler de kapanır; sahipsiz render kalmaz.
  // Ana iş nesnesi (job) yetmez: alt süreç açmış her node (npm, vitest, Blender'ı çağıran betik) libuv
  // yüzünden kendi özel iş nesnesindedir; Windows böyle bir süreci dolu bir iş nesnesine almaz
  // (ERROR_ACCESS_DENIED), boş olana alır. Reddedilen süreç ek bir iş nesnesine (extra) bağlanır.
  static IntPtr job = IntPtr.Zero;
  static System.Collections.Generic.List<IntPtr> extra = new System.Collections.Generic.List<IntPtr>();
  static int capPct = 0;
  static CPU_RATE Rate(int pct) {
    var r = new CPU_RATE();
    if (pct > 0 && pct < 100) { r.ControlFlags = 0x1 | 0x4; r.CpuRate = (uint)(pct * 100); } // ENABLE | HARD_CAP
    return r;
  }
  static IntPtr NewJob(out int err) {
    err = 0;
    IntPtr j = CreateJobObject(IntPtr.Zero, null);
    if (j == IntPtr.Zero) { err = Marshal.GetLastWin32Error(); return j; }
    var x = new EXT_LIMIT();
    x.Basic.LimitFlags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if (!SetInformationJobObject(j, 9, ref x, (uint)Marshal.SizeOf(x))) { err = Marshal.GetLastWin32Error(); CloseHandle(j); return IntPtr.Zero; }
    return j;
  }
  public static int EnsureJob() {
    if (job != IntPtr.Zero) return 0;
    int e;
    IntPtr j = NewJob(out e);
    if (j == IntPtr.Zero) return e;
    job = j;
    return 0;
  }
  // yuzde 1..99 → sert sınır; diğer → sınır kapalı. 0: ok; diğer: Win32 hata kodu (ana iş nesnesi)
  public static int Cap(int pct) { lock (kilit) return CapKilitsiz(pct); }
  static int CapKilitsiz(int pct) {
    int e = EnsureJob();
    if (e != 0) return e;
    capPct = pct;
    var r = Rate(pct);
    e = SetInformationJobObject(job, 15, ref r, 8) ? 0 : Marshal.GetLastWin32Error(); // JobObjectCpuRateControlInformation
    foreach (IntPtr j in extra) SetInformationJobObject(j, 15, ref r, 8);
    return e;
  }
  static bool InJob(IntPtr h, IntPtr j) { bool r; return IsProcessInJob(h, j, out r) && r; }
  // 0: süreç iş nesnelerimizden birinde (kapanınca ölür); diğer: Win32 hata kodu / açılamadı (-1)
  public static int Assign(int pid) {
    int r;
    lock (kilit) r = AssignKilitsiz(pid);
    // Kök kabuk kapı açılmadan yüksek QoS'a geçer (bağlanamasa da).
    Qos(pid);
    return r;
  }
  static int AssignKilitsiz(int pid) {
    if (EnsureJob() != 0) return -2;
    IntPtr h = OpenProcess(0x1101, false, pid); // PROCESS_SET_QUOTA | PROCESS_TERMINATE | QUERY_LIMITED_INFORMATION
    if (h == IntPtr.Zero) return -1;
    try {
      if (InJob(h, job)) return 0;
      foreach (IntPtr j in extra) if (InJob(h, j)) return 0;
      if (AssignProcessToJobObject(job, h)) return 0;
      int e = Marshal.GetLastWin32Error();
      if (e != 5) return e;
      foreach (IntPtr j in extra) if (AssignProcessToJobObject(j, h)) return 0;
      int ne;
      IntPtr n = NewJob(out ne);
      if (n == IntPtr.Zero) return e;
      if (!AssignProcessToJobObject(n, h)) { e = Marshal.GetLastWin32Error(); CloseHandle(n); return e; }
      if (capPct > 0 && capPct < 100) { var r = Rate(capPct); SetInformationJobObject(n, 15, ref r, 8); }
      extra.Add(n);
      return 0;
    } finally { CloseHandle(h); }
  }
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr info, uint len, IntPtr ret);
  // İş nesnesindeki canlı süreçler (JobObjectBasicProcessIdList); doluysa sığanlar okunur.
  static void Uyeler(IntPtr j, System.Collections.Generic.List<int> o) {
    const int n = 4096;
    int boy = 8 + n * IntPtr.Size;
    IntPtr b = Marshal.AllocHGlobal(boy);
    try {
      if (!QueryInformationJobObject(j, 3, b, (uint)boy, IntPtr.Zero) && Marshal.GetLastWin32Error() != 234) return;
      int c = Math.Min(Marshal.ReadInt32(b, 4), n);
      for (int i = 0; i < c; i++) o.Add((int)Marshal.ReadIntPtr(b, 8 + i * IntPtr.Size).ToInt64());
    } finally { Marshal.FreeHGlobal(b); }
  }
  public static int[] JobPids() { lock (kilit) return JobPidsKilitsiz(); }
  static int[] JobPidsKilitsiz() {
    var o = new System.Collections.Generic.List<int>();
    if (job != IntPtr.Zero) Uyeler(job, o);
    foreach (IntPtr j in extra) Uyeler(j, o);
    return o.ToArray();
  }
  // süreç iş nesnelerimizden birinde mi
  public static bool InOurJobs(int pid) {
    if (job == IntPtr.Zero) return false;
    IntPtr h = OpenProcess(0x1000, false, pid); // QUERY_LIMITED_INFORMATION
    if (h == IntPtr.Zero) return false;
    try {
      if (InJob(h, job)) return true;
      foreach (IntPtr j in extra) if (InJob(h, j)) return true;
      return false;
    } finally { CloseHandle(h); }
  }
  public static uint IdleMs() {
    var l = new LASTINPUTINFO(); l.cbSize = (uint)Marshal.SizeOf(l);
    GetLastInputInfo(ref l);
    return unchecked((uint)Environment.TickCount - l.dwTime);
  }
  // 0: ok; diğer: NTSTATUS / açılamadı (-1)
  public static int Suspend(int pid, bool resume) {
    IntPtr h = OpenProcess(0x0800, false, pid); // PROCESS_SUSPEND_RESUME
    if (h == IntPtr.Zero) return -1;
    try { return resume ? NtResumeProcess(h) : NtSuspendProcess(h); } finally { CloseHandle(h); }
  }
}
"@

# Oyun klasörleri: yolu bunlardan birini içeren süreç oyun sayılır.
$gameDirs = @('\steamapps\common\', '\Epic Games\', '\Riot Games\', '\XboxGames\', '\Roblox\Versions\', '\Ubisoft Game Launcher\games\', '\EA Games\')
$shellClasses = @('Progman', 'WorkerW', 'Shell_TrayWnd')

function Probe {
  $fg = [NazikWin]::GetForegroundWindow()
  $full = $null
  if ($fg -ne [IntPtr]::Zero) {
    $cls = New-Object Text.StringBuilder 256
    [void][NazikWin]::GetClassName($fg, $cls, 256)
    $r = New-Object NazikWin+RECT
    $mi = New-Object NazikWin+MONITORINFO
    $mi.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($mi)
    if ($shellClasses -notcontains $cls.ToString() -and [NazikWin]::GetWindowRect($fg, [ref]$r) -and
        [NazikWin]::GetMonitorInfo([NazikWin]::MonitorFromWindow($fg, 2), [ref]$mi)) {
      $m = $mi.rcMonitor
      if ($r.L -le $m.L -and $r.T -le $m.T -and $r.R -ge $m.R -and $r.B -ge $m.B) {
        $fpid = [uint32]0
        [void][NazikWin]::GetWindowThreadProcessId($fg, [ref]$fpid)
        $name = try { (Get-Process -Id $fpid).ProcessName } catch { '?' }
        $full = @{ pid = [int]$fpid; name = $name }
      }
    }
  }
  $state = 0
  [void][NazikWin]::SHQueryUserNotificationState([ref]$state)
  $games = @(Get-Process | Where-Object {
      $p = $_.Path
      $p -and ($gameDirs | Where-Object { $p.IndexOf($_, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
    } | ForEach-Object { @{ pid = $_.Id; name = $_.ProcessName; win = ($_.MainWindowHandle -ne [IntPtr]::Zero) } })
  @{ fullscreen = $full; d3dFullscreen = ($state -eq 3); idleMs = [NazikWin]::IdleMs(); games = $games }
}

# Kapasite modu: çekirdeklerin yüzdesi (en üst çekirdekler; oyunlar genelde alttakileri kullanır).
$cores = [Math]::Min([Environment]::ProcessorCount, 63)
$fullMask = ([long]1 -shl $cores) - 1
function CoreMask([int]$pct) {
  $n = [Math]::Max(1, [Math]::Floor($cores * $pct / 100))
  $fullMask -bxor (([long]1 -shl ($cores - $n)) - 1)
}

function SetProc([int]$id, [long]$mask, [string]$prio) {
  $p = Get-Process -Id $id -ErrorAction Stop
  $p.ProcessorAffinity = [IntPtr]$mask
  $p.PriorityClass = $prio
}

function Limit([int]$pct, [int[]]$ids) {
  $mask = CoreMask $pct
  $cap = [NazikWin]::Cap($pct)
  $failed = @()
  foreach ($id in $ids) {
    try { SetProc $id $mask 'Idle' } catch { $failed += $id }
    [void][NazikWin]::Assign($id) # iç içe iş nesnesi desteklenmezse affinity yeter
  }
  @{ ok = $true; failed = $failed; cekirdek = [Math]::Max(1, [Math]::Floor($cores * $pct / 100)); toplam = $cores; isSiniri = ($cap -eq 0) }
}

function Unlimit([int[]]$ids) {
  [void][NazikWin]::Cap(0)
  $failed = @()
  foreach ($id in $ids) { try { SetProc $id $fullMask 'BelowNormal' } catch { $failed += $id }; [void][NazikWin]::Qos($id) }
  @{ ok = $true; failed = $failed }
}

# pid'den yukarı ata zinciri (komut satırlarıyla): `nazik durdur` sahibi nazik sürecini bulur.
function Ancestry([int]$id) {
  $all = @{}
  foreach ($p in Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CommandLine) { $all[[int]$p.ProcessId] = $p }
  $out = @()
  while ($all.ContainsKey($id) -and $out.Count -lt 32) {
    $p = $all[$id]
    $out += @{ pid = $id; ppid = [int]$p.ParentProcessId; cmd = [string]$p.CommandLine }
    if ([int]$p.ParentProcessId -eq $id) { break }
    $id = [int]$p.ParentProcessId
  }
  @{ zincir = $out }
}

# Alt ağaç. ParentProcessId PID yeniden kullanımında yanıltır: üst süreci çoktan ölmüş bir sürecin
# ParentProcessId'si, o numarayı sonradan alan yeni sürece işaret eder. Çocuk yalnız üstünden sonra
# doğduysa sayılır (2026-10-20: nazik işi ölü üst PID'ini devralınca terminal sunucusunun Claude
# Code oturumları ve konsolları iş nesnesine bağlanıp hep birlikte kapandı).
function Tree([int]$root) {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate
  $kids = @{}
  $dogum = @{}
  foreach ($p in $all) {
    $kids[[int]$p.ParentProcessId] += @([int]$p.ProcessId)
    $dogum[[int]$p.ProcessId] = $p.CreationDate
  }
  $out = New-Object Collections.Generic.List[int]
  if (-not $dogum.ContainsKey($root)) { return @{ pids = $out.ToArray() } }
  $queue = New-Object Collections.Generic.Queue[int]
  $queue.Enqueue($root)
  while ($queue.Count) {
    $id = $queue.Dequeue()
    if ($out.Contains($id)) { continue }
    $out.Add($id)
    foreach ($c in $kids[$id]) {
      if ($c -ne $id -and $dogum[$c] -ge $dogum[$id]) { $queue.Enqueue($c) }
    }
  }
  # Ölü üstlü torunlar: Git Bash (MSYS2) fork+exec'te ara süreç exec'ten sonra kapanır; `bash -c "npx tsc
  # | head"`te head ve npx→node→tsc zinciri ölü bir PID'e bağlı kalır, ParentProcessId ile bulunmaz.
  # Windows onları iş nesnemize yine de alır: kök bizim işimizdeyse işin üyeleri de ağaçtır. Yoksa bu
  # zincirin CPU'su sayılmıyor, tsc çalışırken "slotu bıraktı" alarmı çıkıyordu (2026-12-03).
  if ([NazikWin]::InOurJobs($root)) {
    foreach ($j in [NazikWin]::JobPids()) {
      if ($j -ne $PID -and $dogum.ContainsKey($j) -and -not $out.Contains($j)) { $out.Add($j) }
    }
  }
  @{ pids = $out.ToArray() }
}

# CPU sıcaklığı (°C). Önce LibreHardwareMonitor (kuruluysa, WMI: CPU Package/Core Max), yoksa ACPI termal
# bölge sayacı (yönetici gerekmez; dizüstülerde var, masaüstünde çoğu zaman yok). Çalışmayan kaynak
# bir daha denenmez; hiçbiri yoksa c = null (nazik sıcaklık korumasını uygulamaz).
$script:isiKaynaklari = @('lhm', 'acpi')
function Sicaklik {
  foreach ($k in @($script:isiKaynaklari)) {
    try {
      if ($k -eq 'lhm') {
        $v = @(Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -Filter "SensorType='Temperature'" -ErrorAction Stop |
          Where-Object { $_.Name -match 'CPU Package|Core Max|Core \(Tctl' } | ForEach-Object { [double]$_.Value })
      } else {
        $v = @(Get-CimInstance -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop |
          ForEach-Object { [double]$_.HighPrecisionTemperature / 10 - 273.15 } | Where-Object { $_ -gt 0 -and $_ -lt 130 })
      }
      if ($v.Count) { return @{ c = [math]::Round(($v | Measure-Object -Maximum).Maximum, 1); kaynak = $k } }
      if ($k -eq 'acpi') { $script:isiKaynaklari = @($script:isiKaynaklari | Where-Object { $_ -ne $k }) }
    } catch {
      $script:isiKaynaklari = @($script:isiKaynaklari | Where-Object { $_ -ne $k })
    }
  }
  @{ c = $null; kaynak = $null }
}

# Başlık çubuğu sistem göstergesi (meter.mjs), 2 sn'de bir. WMI sorgusu çağrı başına 7–12 ms CPU (artı
# WMI sağlayıcısının yükü) tuttuğu için aynı sayaçlar .NET PerformanceCounter ile okunur (~1–2 ms):
#   y  → CPU % (Görev Yöneticisi'nin "% Processor Utility"si; iki çağrı arasının ortalaması, ilk çağrı taban)
#   c  → CPU °C: Sicaklik ile aynı kaynak sırası. LibreHardwareMonitor varsa Sicaklik; yoksa ACPI termal
#        bölge ("Thermal Zone Information", Sicaklik'in WMI'dan okuduğu sayacın kendisi, aynı süzgeç).
# Sayaç açılamazsa (ör. yerelleştirilmiş sayaç adları) WMI yoluna düşer: u, b ham sayaç (Δu/Δb = %) ve Sicaklik.
$script:pcCpu = $null; $script:pcIsi = $null; $script:pcYok = $false
function Olcum {
  if (-not $script:pcYok -and -not $script:pcCpu) {
    try {
      $script:pcCpu = New-Object System.Diagnostics.PerformanceCounter('Processor Information', '% Processor Utility', '_Total')
      $null = $script:pcCpu.NextValue()
      $ad = 'Thermal Zone Information'
      $script:pcIsi = @(if ([Diagnostics.PerformanceCounterCategory]::Exists($ad)) {
          ([Diagnostics.PerformanceCounterCategory]::new($ad)).GetInstanceNames() | ForEach-Object {
            New-Object System.Diagnostics.PerformanceCounter($ad, 'High Precision Temperature', $_) } })
      return @{ y = $null; c = $null; kaynak = $null }
    } catch { $script:pcYok = $true; $script:pcCpu = $null }
  }
  if ($script:pcCpu) {
    $y = $null
    try { $y = [math]::Round([double]$script:pcCpu.NextValue(), 1) } catch { }
    # LibreHardwareMonitor kuruluysa nazik onu okur: aynısı
    if ($script:isiKaynaklari -contains 'lhm') {
      $s = Sicaklik
      if ($s.kaynak -eq 'lhm') { return @{ y = $y; c = $s.c; kaynak = $s.kaynak } }
    }
    $v = @($script:pcIsi | ForEach-Object { try { [double]$_.NextValue() / 10 - 273.15 } catch { } } | Where-Object { $_ -gt 0 -and $_ -lt 130 })
    if ($v.Count) { return @{ y = $y; c = [math]::Round(($v | Measure-Object -Maximum).Maximum, 1); kaynak = 'acpi' } }
    return @{ y = $y; c = $null; kaynak = $null }
  }
  $u = $null; $b = $null
  try {
    $p = Get-CimInstance Win32_PerfRawData_Counters_ProcessorInformation -Filter "Name='_Total'" -Property PercentProcessorUtility, PercentProcessorUtility_Base -ErrorAction Stop
    $u = [double]$p.PercentProcessorUtility; $b = [double]$p.PercentProcessorUtility_Base
  } catch { }
  $s = Sicaklik
  @{ u = $u; b = $b; c = $s.c; kaynak = $s.kaynak }
}

# Yardımcı ve onu açan nazik de penceresiz arka plan süreci: EcoQoS'ta kendi döngüleri (kapı, ağaç taraması)
# dakikalarca gecikiyordu. Kendini ve üstünü yüksek QoS'a alır; iş nesnesi üyelerini zamanlayıcı izler.
[void][NazikWin]::Qos($PID)
if ($UstPid -gt 0) { [void][NazikWin]::Qos($UstPid) }
[NazikWin]::QosBaslat(500)

# Eski Türkçe komut sözcükleri → İngilizce (takma ad).
$OldCommands = @{
  sicaklik = 'temperature'; olcum = 'measure'; bagla = 'attach'; ata = 'ancestry'
  isler = 'jobs'; basla = 'starttime'; kullanim = 'usage'
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $cmd, $arg = $line.Trim() -split '\s+', 2
  if ($OldCommands.ContainsKey([string]$cmd)) { $cmd = $OldCommands[[string]$cmd] }
  try {
    $res = switch ($cmd) {
      'probe' { Probe }
      'temperature' { Sicaklik }
      'measure' { Olcum }
      'tree' { Tree ([int]$arg) }
      'limit' {
        $pct, $list = $arg -split '\s+', 2
        Limit ([int]$pct) @($list -split ',' | Where-Object { $_ } | ForEach-Object { [int]$_ })
      }
      'info' {
        @{ procs = @($arg -split ',' | Where-Object { $_ } | ForEach-Object {
          try { $p = Get-Process -Id ([int]$_) -ErrorAction Stop; @{ pid = $p.Id; affinity = [long]$p.ProcessorAffinity; priority = [string]$p.PriorityClass } } catch { }
        }); cores = $cores }
      }
      'qos' {
        $o = @{}
        foreach ($id in @($arg -split ',' | Where-Object { $_ })) { $q = [NazikWin]::QosOku([int]$id); if ($q) { $o["$id"] = $q } }
        @{ qos = $o }
      }
      'unlimit' { Unlimit @($arg -split ',' | Where-Object { $_ } | ForEach-Object { [int]$_ }) }
      'attach' {
        $fails = @($arg -split ',' | Where-Object { $_ } | Where-Object { [NazikWin]::Assign([int]$_) -ne 0 })
        @{ ok = $true; failed = $fails }
      }
      'ancestry' { Ancestry ([int]$arg) }
      'usage' {
        $ids = @($arg -split ',' | Where-Object { $_ } | ForEach-Object { [int]$_ })
        $filtre = ($ids | ForEach-Object { "ProcessId=$_" }) -join ' OR '
        $o = @{}
        if ($filtre) {
          foreach ($p in Get-CimInstance Win32_Process -Filter $filtre -Property ProcessId, KernelModeTime, UserModeTime, WriteTransferCount) {
            $o["$($p.ProcessId)"] = @{ cpuMs = [long](([double]$p.KernelModeTime + [double]$p.UserModeTime) / 10000); yazma = [long]$p.WriteTransferCount }
          }
        }
        @{ kullanim = $o }
      }
      'starttime' {
        $o = @{}
        foreach ($id in @($arg -split ',' | Where-Object { $_ })) {
          try { $o["$id"] = [long]((Get-Process -Id ([int]$id) -ErrorAction Stop).StartTime.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds } catch { }
        }
        @{ baslangic = $o }
      }
      'jobs' {
        @{ isler = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -Property ProcessId, ParentProcessId, CommandLine, CreationDate |
          Where-Object { $_.CommandLine -match 'nazik[\\/].*cli\.mjs"?\s+(calistir|run)\b' } |
          ForEach-Object { @{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; cmd = [string]$_.CommandLine; baslangic = $_.CreationDate.ToString('s') } }) }
      }
      { $_ -in 'suspend', 'resume' } {
        $fails = @($arg -split ',' | Where-Object { $_ } | Where-Object { [NazikWin]::Suspend([int]$_, $cmd -eq 'resume') -ne 0 })
        @{ ok = $true; failed = $fails }
      }
      default { @{ error = "bilinmeyen komut: $cmd" } }
    }
  } catch {
    $res = @{ error = $_.Exception.Message }
  }
  [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}
