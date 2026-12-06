// Günlük tam test koşusu (karar .memory/decisions.md 2026-12-02): teslim yalnız değişenleri etkileyen
// testleri (vitest --changed, "genel" projesi) koşar; gerçek Windows süreç/zamanlama/kilit testleri
// ("sirali" projesi, vitest.config.mts) teslimde hiç, yavaş uçtan uca testler ("uctan-uca") yalnız
// artımlı teslimde değişene dayanıyorsa koşar. Tam takım (üç proje) günde bir kez,
// yalnız gece penceresinde (SIRALI_SAAT–SIRALI_BITIS, İstanbul) canlı checkout'ta nazik ağır iş sırasıyla
// koşar; gündüz açılan/yeniden başlayan koordinatör tetiklemez (ağır slotu ~16 dk tutar); düşen test olursa koordinatöre
// tek sağlık uyarısı düşer. Çıktı LOG_DIR\gunluk-tam-test.log'a yazılır (son koşu). Typecheck burada
// yok: apps/web'in typecheck'i (next typegen) canlı checkout'a dosya yazar; teslim etkilenen paketlerin
// ve onlara dayananların typecheck'ini zaten koşar.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { logFile } from "@workspace/shared/yerlesim";
import { envBoth, FULL_TEST_LAST_DAY_KEY } from "@workspace/shared";
import { type Db, readSetting, writeSetting } from "@workspace/db";
import type { Logger } from "./logger";
import { failingSummary, failingTests } from "./check-record";
import { localParts } from "./time";

/** Gece penceresi (İstanbul): koşu yalnız [SIRALI_SAAT, SIRALI_BITIS) saatleri arasında başlar. Makine
 * pencereyi uykuda geçirdiyse o gün koşu yok; ertesi gece koşar. */
export const QUEUE_START_HOUR = 3;
export const QUEUE_END_HOUR = 7;
const LAST_DAY = FULL_TEST_LAST_DAY_KEY;

export interface RunResult {
  kod: number;
  cikti: string;
}

export interface LogFullTestDependency {
  db: Db;
  log: Logger;
  /** Tam test takımını koşar (testlerde değiştirilir). */
  run: () => Promise<RunResult>;
  /** Düşen test uyarısı (koordinatör sohbetine). */
  bildir: (text: string) => void;
  /** Son koşunun tam çıktısı nereye yazılır (yoksa yazılmaz). */
  logFile?: string;
  now?: () => Date;
}

export type FullTestResult = "yok" | "suruyor" | "basladi";

export class LogFullTest {
  private suren: Promise<void> | null = null;

  constructor(private readonly d: LogFullTestDependency) {}

  private lastDay(): string | undefined {
    return readSetting(this.d.db, LAST_DAY);
  }

  private writeLastDay(day: string): void {
    writeSetting(this.d.db, LAST_DAY, day);
  }

  /** Dakikada bir çağrılır. Koşu başladıysa bitişini bekleten söz `bekle()` ile alınır. */
  tick(): FullTestResult {
    if (this.suren) return "suruyor";
    const now = this.d.now?.() ?? new Date();
    const p = localParts(now);
    const day = p.date;
    if (p.hour < QUEUE_START_HOUR || p.hour >= QUEUE_END_HOUR || this.lastDay() === day)
      return "yok";
    // Önce gün yazılır: koşu yarıda kalsa (yeniden başlatma) aynı gün tekrar denenmez.
    this.writeLastDay(day);
    this.d.log.info({ gun: day }, "daily full test run started");
    this.suren = this.calistir(day).finally(() => {
      this.suren = null;
    });
    return "basladi";
  }

  /** Süren koşu (yoksa hemen çözülür). */
  bekle(): Promise<void> {
    return this.suren ?? Promise.resolve();
  }

  private async calistir(day: string): Promise<void> {
    let r: RunResult;
    try {
      r = await this.d.run();
    } catch (error) {
      r = { kod: 1, cikti: String(error) };
    }
    if (this.d.logFile) {
      try {
        writeFileSync(this.d.logFile, r.cikti);
      } catch {
        // günlük yazılamadıysa uyarı yine gider
      }
    }
    if (r.kod === 0) {
      this.d.log.info({ gun: day }, "daily full test run passed");
      return;
    }
    const failing = failingTests(r.cikti);
    this.d.log.warn({ gun: day, dusen: failing.length }, "daily full test run failed");
    const detail = failing.length
      ? `${failing.length} test(s) failed:\n${failingSummary(failing, 5)}`
      : `exit code ${r.kod}; no test name found:\n${r.cikti.slice(-800)}`;
    this.d.bildir(
      `Health warning · the daily full test run (including the real Windows process/lock tests) failed, ${detail}` +
        (this.d.logFile ? `\nFull output: ${this.d.logFile}` : ""),
    );
  }
}

/** Canlı kullanım: `nazik calistir --yalniz -- node scripts/test-slot.mjs` (repo kökünde, iki proje). */
export function runFullTest(repoRoot: string): Promise<RunResult> {
  return new Promise((resolve) => {
    const p = spawn(
      process.execPath,
      [
        join(repoRoot, "packages", "nazik", "cli.mjs"),
        "calistir",
        // CPU havuzunu tek başına alır: yanında render/derleme/yük testi koşunca tam takım 4-5 kat
        // uzayıp zaman aşımlarına düşüyordu (2026-12-06: 71 dk, 68 test).
        "--yalniz",
        "--",
        process.execPath,
        join(repoRoot, "scripts", "test-slot.mjs"),
      ],
      {
        cwd: repoRoot,
        windowsHide: true,
        // kaynak: pencerede sahibi "Sistem" görünsün (rolü yok)
        env: {
          ...process.env,
          ...envBoth("THROTTLE_LABEL", "NAZIK_ETIKET", "daily full test"),
          ...envBoth("THROTTLE_SOURCE", "NAZIK_KAYNAK", "sistem"),
        },
      },
    );
    let output = "";
    const collect = (d: Buffer) => {
      output += d.toString();
      if (output.length > 2_000_000) output = output.slice(-1_000_000);
    };
    p.stdout.on("data", collect);
    p.stderr.on("data", collect);
    p.on("error", (e) => resolve({ kod: 1, cikti: `${output}\n${String(e)}` }));
    p.on("close", (code) => resolve({ kod: code ?? 1, cikti: output }));
  });
}

/** Kayıt yolu (index.ts). */
export const fullTestLogPath = (logDir: string) => logFile(logDir, "gunluk-tam-test.log");
