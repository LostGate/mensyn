// Uçtan uca (gerçek conpty + TeamTerminals + ClaudeGuncelleyici, sahte npm/exe; ağ yok):
// kur → dene → geçiş, açık terminal kesilmez, sürüm hatası tetiği → hemen yükseltme ve hatalı
// terminalin aynı oturumla yeniden açılması, açılışta çöken sürüm → geri dönüş, kilitli eski sürüm
// sonradan silinir, toplu konsol kapanmasında (Windows kapanışı) sürüm işaretlenmez. Senaryo ayrı node sürecinde (test-sureci/claude-surum-senaryo.ts).
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const windows = process.platform === "win32";
const tsx = createRequire(import.meta.url).resolve("tsx/cli");
const scenario = join(import.meta.dirname, "test-process", "claude-version-scenario.ts");

/** Senaryo süresi: tek başına ~1 dk; tam test yükünde uzayabilir. */
const SCENARIO_MS = 240_000;

/**
 * Senaryoyu ayrı süreçte koşar. spawnSync kullanılmaz: süre dolunca yalnız tsx ölür, conpty altındaki
 * sahte claude.exe torunları stdout borusunu açık tuttuğu için spawnSync dönmez ve olay döngüsünü
 * kilitlediğinden vitest'in süre sınırı da işlemez (2026-12-04: tam test 45 dk asılı kaldı). Burada
 * süre dolunca bütün ağaç PID ile kapatılır; test asılmak yerine düşer.
 */
function runScenario(ms: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [tsx, scenario], {
      cwd: join(import.meta.dirname, "..", ".."),
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    let done = false;
    const finish = (note = "") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ stdout, stderr: stderr + note });
    };
    const timer = setTimeout(() => {
      if (child.pid)
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
      finish(`\nsenaryo ${ms} ms içinde bitmedi; süreç ağacı kapatıldı`);
    }, ms);
    // "close" beklenmez: torun süreç boruyu tutarsa close hiç gelmeyebilir.
    child.on("exit", () => setTimeout(() => finish(), 200));
    child.on("error", (e) => finish(`\n${String(e)}`));
  });
}

describe.runIf(windows)("Claude Code otomatik yükseltme (uçtan uca)", () => {
  it(
    "kurar, dener, geçer; hata tetiğinde hemen yükseltir; çöken sürümden geri döner",
    async () => {
      const p = await runScenario(SCENARIO_MS);
      const line = p.stdout.split(/\r?\n/).find((l) => l.startsWith("SONUC "));
      expect(line, `${p.stdout}\n${p.stderr}`).toBeDefined();
      const s = JSON.parse(line!.slice(6)) as Record<string, unknown>;
      expect(s.hata, JSON.stringify(s)).toBeUndefined();
      expect(s).toMatchObject({
        firstActive: "0.3.900",
        triggerNeeded: "2.1.901",
        triggerAfterActive: "0.3.901",
        triggerAfterBackup: "0.3.900",
        refreshed: ["calisan1"],
        worker1New: true,
        worker2NotCut: true,
        brokenSkipped: "0.3.902",
        lockedDeleteFailed: ["0.3.900"],
        backReturnActive: "0.3.901",
        kotu: ["0.3.902"],
        worker3Open: true,
        lastDeletable: [],
        oldFolderExists: false,
        // 2026-11-24/29 olayı: toplu 0x40010004 → kapanış beklenir → 0xC0000142 ×2 aralıklı denenir
        bulkShutdownDetected: true,
        shutdownWaited: true,
        ortamHatasi: 4,
        bulkAfterActive: "0.3.901",
        bulkAfterBad: ["0.3.902"],
      });
    },
    SCENARIO_MS + 30_000,
  );
});
