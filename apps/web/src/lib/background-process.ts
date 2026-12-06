// Çalışanın arka plan komutunun süreci (2026-12-03, "Arkada ne var" penceresi): Claude Code her komutu
// kendi sürecinin (`claude.exe --name <rol>`) doğrudan çocuğu olan bir kabukta (`bash.exe -c "…komut…"`,
// PowerShell) çalıştırır. Komut metniyle eşleşen çocuk o işin kökü; Durdur yalnız onun ağacını kapatır.
// Süreç listesi yalnız pencere bir komutu seçince ya da durdurunca okunur (kapalıyken yük yok).
import { execFile } from "node:child_process";

export interface ClaudeProcess {
  pid: number;
  /** `--name` değeri (rol); yoksa undefined. */
  ad?: string;
  cocuklar: { pid: number; cmd: string; baslangic: number }[];
}

/** Claude Code komut satırındaki `--name <rol>`. */
export function claudeName(cmd: string): string | undefined {
  const m = /\s--name\s+(?:"([^"]+)"|(\S+))/.exec(cmd);
  return m?.[1] ?? m?.[2];
}

/** Eşleşmede kullanılan komut sözcükleri: tırnak/kaçış atılır, en az 3 harf, en çok 10 sözcük. */
export function commandWords(command: string): string[] {
  return command
    .replace(/["'`\\]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !/^(&&|\|\||2>&1)$/.test(t))
    .slice(0, 10);
}

const plain = (s: string) => s.replace(/["'`\\]/g, " ").replace(/\s+/g, " ");

/**
 * Rolün Claude Code sürecinin çocukları arasında komutu taşıyan kabuk (saf). Birden çok aday varsa
 * başlangıcı komutun kayıt anına en yakın olan; hiçbiri yoksa null.
 */
export function findCommandProcess(
  processes: ClaudeProcess[],
  role: string,
  command: string,
  time: number,
): { pid: number; baslangic: number } | null {
  const words = commandWords(command);
  if (!words.length) return null;
  const candidates = processes
    .filter((s) => s.ad === role)
    .flatMap((s) => s.cocuklar)
    .filter((c) => {
      const d = plain(c.cmd);
      return words.every((t) => d.includes(t));
    });
  if (!candidates.length) return null;
  const en = candidates.reduce((a, b) =>
    Math.abs(b.baslangic - time) < Math.abs(a.baslangic - time) ? b : a,
  );
  return { pid: en.pid, baslangic: en.baslangic };
}

const PS = `
$ErrorActionPreference = 'SilentlyContinue'
$out = @()
foreach ($c in Get-CimInstance Win32_Process -Filter "Name='claude.exe'" -Property ProcessId, CommandLine) {
  $kids = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($c.ProcessId)" -Property ProcessId, CommandLine, CreationDate |
    ForEach-Object { @{ pid = [int]$_.ProcessId; cmd = [string]$_.CommandLine; bas = $_.CreationDate.ToUniversalTime().ToString('o') } })
  $out += @{ pid = [int]$c.ProcessId; cmd = [string]$c.CommandLine; kids = $kids }
}
ConvertTo-Json -InputObject @($out) -Depth 4 -Compress
`;

/** Çalışan Claude Code süreçleri ve doğrudan çocukları (Windows; başka sistemde boş). */
export function claudeProcesses(): Promise<ClaudeProcess[]> {
  if (process.platform !== "win32") return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", PS],
      { windowsHide: true, timeout: 15_000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) return resolve([]);
        try {
          const raw = JSON.parse(stdout.trim() || "[]") as {
            pid: number;
            cmd: string;
            kids?: { pid: number; cmd: string; bas: string }[] | null;
          }[];
          resolve(
            raw.map((c) => ({
              pid: c.pid,
              ...(claudeName(c.cmd ?? "") ? { ad: claudeName(c.cmd ?? "") } : {}),
              cocuklar: (c.kids ?? []).map((k) => ({
                pid: k.pid,
                cmd: k.cmd ?? "",
                baslangic: Date.parse(k.bas),
              })),
            })),
          );
        } catch {
          resolve([]);
        }
      },
    );
  });
}

/** Sürecin bütün ağacını kapatır (taskkill /T). Hata metni ya da null. */
export function closeTree(pid: number): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      "taskkill.exe",
      ["/PID", String(pid), "/T", "/F"],
      { windowsHide: true, timeout: 15_000 },
      (err, _out, stderr) => resolve(err ? stderr.trim() || err.message : null),
    );
  });
}
