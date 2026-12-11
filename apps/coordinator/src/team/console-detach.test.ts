// Uçtan uca (gerçek Windows conpty): terminallerin konsolları (conhost --headless) hep birlikte ölünce
// terminaller kendiliğinden, oturum sürdürülerek yeniden açılır; konsolsuz kalan eski süreç kapatılır
// (aynı oturum iki kez açık kalmaz). 2026-10-20: altı terminal aynı anda kapandı, elle açıldı.
// Senaryo ayrı node sürecinde koşar (test-sureci/konsol-kopmasi-senaryo.ts): konsolları öldürmek
// süreci node-pty'nin yerel kodunda düşürebiliyor (0xC0000005, konsollar ölür ölmez, onExit
// gelmeden; ayrı süreçte de ~%30) ya da çıkışta takabiliyordu. vitest işçisi düşünce sonuç
// kayboluyor, tüm takım kırmızı oluyordu (2026-10-20: üç birleştirme durdu). Yalnız çocuk
// 0xC0000005 ile SONUÇ YAZMADAN ölürse senaryo yeniden koşulur; sonuç gelir de denetim tutmazsa ya
// da çocuk başka bir nedenle ölürse test hemen kırmızıdır.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { terminalRoleList } from "@workspace/shared";

const windows = process.platform === "win32";
const tsx = createRequire(import.meta.url).resolve("tsx/cli");
const scenario = join(import.meta.dirname, "test-process", "console-detach-scenario.ts");
const ACCESS_VIOLATION = 0xc0000005;
const ATTEMPT = 6;
const SCENARIO_MS = 80_000;

type Result = {
  hata?: string;
  acik?: string[];
  eskiYasayan?: string[];
  surdurulen?: string[];
  beklenmedik?: number;
};
type Run = { sonuc: Result | undefined; cikti: string; kod: number | null };

function runScenario(): Promise<Run> {
  return new Promise((done) => {
    const p = spawn(process.execPath, [tsx, scenario], {
      cwd: join(import.meta.dirname, "..", ".."),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    let result: Result | undefined;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(time);
      // Yalnız kendi çocuğumuz ve onun altındakiler (sahte claude'lar, konsollar).
      if (p.exitCode === null && p.pid)
        spawnSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { windowsHide: true });
      done({ sonuc: result, cikti: output, kod: p.exitCode });
    };
    const time = setTimeout(close, SCENARIO_MS);
    p.stdout.on("data", (d: Buffer) => {
      output += String(d);
      const m = /^SONUC (.*)$/m.exec(output);
      if (m && !result) {
        result = JSON.parse(m[1]!) as Result;
        close();
      }
    });
    p.stderr.on("data", (d: Buffer) => (output += String(d)));
    p.on("close", close);
  });
}

describe.skipIf(!windows)("konsol kopması (uçtan uca)", () => {
  it(
    "tüm konsollar ölünce her terminal tek kez kendiliğinden, oturumu sürdürerek açılır",
    async () => {
      let r = await runScenario();
      for (let i = 1; i < ATTEMPT && !r.sonuc && r.kod === ACCESS_VIOLATION; i++) {
        console.warn(
          `konsol-kopmasi: senaryo süreci node-pty içinde çöktü (0xC0000005); deneme ${i + 1}`,
        );
        r = await runScenario();
      }
      const { sonuc: result, cikti: output, kod: code } = r;
      expect(
        result,
        `senaryo sonuç vermedi (çıkış ${code}):\n${output.slice(-2000)}`,
      ).toBeDefined();
      expect(result!.hata).toBeUndefined();
      const roles = terminalRoleList()
        .map((r) => r.id)
        .sort();
      expect([...result!.acik!].sort()).toEqual(roles);
      expect(result!.eskiYasayan).toEqual([]);
      expect([...result!.surdurulen!].sort()).toEqual(roles);
      expect(result!.beklenmedik).toBe(terminalRoleList().length);
    },
    ATTEMPT * (SCENARIO_MS + 5_000),
  );
});
