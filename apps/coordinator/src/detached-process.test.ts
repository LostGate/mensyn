import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFile(f: string, ms: number): Promise<boolean> {
  const son = Date.now() + ms;
  while (Date.now() < son) {
    try {
      if (existsSync(f) && readFileSync(f, "utf8").includes("bitti")) return true;
    } catch {
      // yazılırken EBUSY: sonraki turda yeniden dene
    }
    await wait(200);
  }
  return false;
}

/**
 * Gerçek senaryo: koordinatör ayriBaslat ile bir powershell betiği başlatır, betik koordinatörü
 * ağacıyla kapatır (stop.ps1 Stop-ProcessTree). Betik her iki durumda da yaşamalı ve
 * [Console] kullanabilmeli (gizli konsol). 2026-10-08: hedef ara sürecin job nesnesinde kalıp
 * ara süreç çıkınca ölüyordu; canlı güncelleme hiç başlamadı.
 */
describe.runIf(process.platform === "win32")("startSeparate (gerçek Windows, uçtan uca)", () => {
  it("powershell betiği başlar, [Console] kullanır ve başlatanın ağacı kapatılsa da tamamlanır", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ayri-"));
    const log = join(dir, "gunluk.txt");
    const script = join(dir, "betik.ps1");
    writeFileSync(
      script,
      [
        '$ErrorActionPreference = "Stop"',
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8", // konsol yoksa hata verir
        `"basladi $PID" | Add-Content -Path '${log}'`,
        "Start-Sleep -Seconds 3",
        `"bitti" | Add-Content -Path '${log}'`,
      ].join("\r\n"),
    );
    // Sahte koordinatör: ayriBaslat'ı çağırır ve sonra kapatılmayı bekler.
    const module = pathToFileURL(join(import.meta.dirname, "detached-process.ts")).href;
    const code = `import { startSeparate } from ${JSON.stringify(module)};
startSeparate("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ${JSON.stringify(script)}], { cwd: ${JSON.stringify(dir)} });
setInterval(() => {}, 1000);`;
    const fake = join(dir, "sahte.mts");
    writeFileSync(fake, code);
    const coordinator = spawn(process.execPath, ["--import", "tsx", fake], {
      windowsHide: true,
      stdio: "ignore",
    });
    try {
      // Betik başlasın, sonra sahte koordinatörü ağacıyla kapat (yalnız bizim başlattığımız PID).
      // Betik dosyaya yazarken okuma EBUSY verebilir (Windows paylaşım kilidi): o turda boş say, yeniden dene.
      const read = () => {
        try {
          return existsSync(log) ? readFileSync(log, "utf8") : "";
        } catch {
          return "";
        }
      };
      const son = Date.now() + 40_000;
      while (!read().includes("basladi") && Date.now() < son) await wait(200);
      expect(read()).toMatch(/basladi \d+/);
      execFileSync("taskkill", ["/PID", String(coordinator.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      expect(await waitFile(log, 40_000)).toBe(true);
    } finally {
      coordinator.kill();
    }
  }, 120_000);

  it("başlatan süreç ayriBaslat'tan hemen sonra çıksa da hedef başlar", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ayri-"));
    const log = join(dir, "gunluk.txt");
    const module = pathToFileURL(join(import.meta.dirname, "detached-process.ts")).href;
    const fake = join(dir, "hemen-cik.mts");
    writeFileSync(
      fake,
      `import { startSeparate } from ${JSON.stringify(module)};
startSeparate("powershell.exe", ["-NoProfile", "-Command", ${JSON.stringify(`[Console]::OutputEncoding = [Text.Encoding]::UTF8; 'bitti' | Add-Content -Path '${log}'`)}], { cwd: ${JSON.stringify(dir)} });
process.exit(0);`,
    );
    execFileSync(process.execPath, ["--import", "tsx", fake], {
      windowsHide: true,
      stdio: "ignore",
    });
    expect(await waitFile(log, 40_000)).toBe(true);
  }, 60_000);

  it("konsolsuz node hedefi başlar ve çıktısı dosyaya yazılır", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ayri-"));
    const output = join(dir, "cikti.log");
    const { startSeparate } = await import("./detached-process");
    startSeparate(process.execPath, ["-e", "setTimeout(() => console.log('bitti'), 500)"], {
      cwd: dir,
      cikti: output,
      konsolsuz: true,
    });
    expect(await waitFile(output, 40_000)).toBe(true);
  }, 60_000);
});
