import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Logger } from "./logger";
import { LogFullTest, type RunResult } from "./daily-full-test";
import { failingTests } from "./check-record";

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
/** İstanbul saati (UTC+3). */
const ist = (s: string) => new Date(`${s}+03:00`);

const FAILING_OUTPUT = ` FAIL  |sirali| apps/coordinator/src/canli-guncelle-betik.test.ts > betik > kilitte bekler
Error: EBUSY: resource busy or locked
`;

describe("günlük tam test koşusu", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let now: Date;
  let runs: number;
  let result: RunResult;
  let warnings: string[];
  let g: LogFullTest;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-tam-test-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    runs = 0;
    result = { kod: 0, cikti: "ok" };
    warnings = [];
    g = new LogFullTest({
      db,
      log,
      run: async () => {
        runs++;
        return result;
      },
      bildir: (m) => warnings.push(m),
      logFile: join(dir, "gunluk-tam-test.log"),
      now: () => now,
    });
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("yalnız 03:00–07:00 arasında, günde bir kez koşar; gündüz (yeniden başlatmada da) tetiklenmez", async () => {
    now = ist("2026-12-03T02:59");
    expect(g.tick()).toBe("yok");
    now = ist("2026-12-03T03:00");
    expect(g.tick()).toBe("basladi");
    expect(g.tick()).toBe("suruyor");
    await g.bekle();
    now = ist("2026-12-03T14:00");
    expect(g.tick()).toBe("yok");
    now = ist("2026-12-04T21:56"); // koordinatör gündüz/akşam yeniden başladı: koşmaz
    expect(g.tick()).toBe("yok");
    now = ist("2026-12-05T07:00");
    expect(g.tick()).toBe("yok");
    now = ist("2026-12-05T06:59");
    expect(g.tick()).toBe("basladi");
    await g.bekle();
    expect(runs).toBe(2);
    expect(warnings).toEqual([]);
  });

  it("düşen testte koordinatöre tek sağlık uyarısı düşer, çıktı günlüğe yazılır", async () => {
    result = { kod: 1, cikti: FAILING_OUTPUT };
    now = ist("2026-12-03T03:05");
    g.tick();
    await g.bekle();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^Health warning · the daily full test run/);
    expect(warnings[0]).toContain("canli-guncelle-betik.test.ts");
    expect(readFileSync(join(dir, "gunluk-tam-test.log"), "utf8")).toBe(FAILING_OUTPUT);
  });

  it("koşu hata fırlatsa da uyarı düşer ve aynı gün tekrar denenmez", async () => {
    g = new LogFullTest({
      db,
      log,
      run: async () => {
        runs++;
        throw new Error("nazik açılamadı");
      },
      bildir: (m) => warnings.push(m),
      now: () => now,
    });
    now = ist("2026-12-03T04:00");
    g.tick();
    await g.bekle();
    expect(warnings[0]).toContain("nazik açılamadı");
    expect(g.tick()).toBe("yok");
    expect(runs).toBe(1);
  });

  it("renkli vitest çıktısından proje etiketli (çizgisiz) düşen test adlarını çıkarır (2026-12-02 koşusu)", () => {
    // veri\logs\gunluk-tam-test.log satırları, ANSI kodlarıyla birebir
    const output = [
      "\u001b[31m⎯⎯⎯⎯⎯⎯⎯\u001b[39m\u001b[1m\u001b[41m Failed Tests 2 \u001b[49m\u001b[22m\u001b[31m⎯⎯⎯⎯⎯⎯⎯\u001b[39m",
      "",
      "\u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m \u001b[30m\u001b[45m sirali \u001b[49m\u001b[39m packages/nazik/nazik.test.ts\u001b[2m > \u001b[22mnazik render sırası (gerçek Windows)\u001b[2m > \u001b[22mnazik takılma: kapanmayan komut, boştaki iş\u001b[2m > \u001b[22msahibi ölmüş boş iş kısa eşikte (sahipsizBosSn) slotu bırakır; sahibi yaşarken bırakmaz",
      "\u001b[31m\u001b[1mAssertionError\u001b[22m: expected false to be true // Object.is equality\u001b[39m",
      "",
      "\u001b[31m\u001b[2m⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/2]⎯\u001b[22m\u001b[39m",
      "",
      "\u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m \u001b[30m\u001b[46m genel \u001b[49m\u001b[39m apps/coordinator/src/teslim-kilidi.test.ts\u001b[2m > \u001b[22mteslim kilidi ve sırası (uçtan uca)\u001b[2m > \u001b[22mölü sahipli kilit hemen bırakılır (nabızlı ya da nabızsız)",
      "\u001b[31m\u001b[1mAssertionError\u001b[22m: expected 5756 to be less than 4000\u001b[39m",
    ].join("\r\n");
    const failing = failingTests(output);
    expect(failing.map((t) => t.ad)).toEqual([
      "packages/nazik/nazik.test.ts > nazik render sırası (gerçek Windows) > nazik takılma: kapanmayan komut, boştaki iş > sahibi ölmüş boş iş kısa eşikte (sahipsizBosSn) slotu bırakır; sahibi yaşarken bırakmaz",
      "apps/coordinator/src/teslim-kilidi.test.ts > teslim kilidi ve sırası (uçtan uca) > ölü sahipli kilit hemen bırakılır (nabızlı ya da nabızsız)",
    ]);
    expect(failing[1]!.hata[0]).toContain("expected 5756 to be less than 4000");
    // düz çıktı biçimi de okunmaya devam eder
    expect(failingTests(FAILING_OUTPUT).map((t) => t.dosya)).toEqual([
      "apps/coordinator/src/canli-guncelle-betik.test.ts",
    ]);
  });
});
