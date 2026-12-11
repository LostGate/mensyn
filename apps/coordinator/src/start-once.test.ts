// start.ps1 aynı anda tek başlatma (2026-12-09): oturum açılışında masaüstü uygulaması ve Görev
// Zamanlayıcı birlikte start.ps1 çalıştırınca ikincisi servisleri yeniden başlatıyordu (uzak bağlantı
// koptu). Ölçüt: -Sessiz çağrı servisler sağlıklıysa dokunmaz; süren başlatma varken bekler.
import { spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { repoRoot } from "./env";

const run = process.platform === "win32";

/** Async: test süreci sahte sağlık sunucusuna yanıt verebilsin diye execFileSync kullanılmaz. */
function ps(args: string[]): Promise<{ code: number | null; ms: number }> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const c = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], {
      stdio: "ignore",
      windowsHide: true,
    });
    c.on("exit", (code) => resolve({ code, ms: Date.now() - t0 }));
  });
}

describe.runIf(run)("start.ps1: tek başlatma", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-start-once-"));
  const system = join(tmp, "system");
  const script = join(system, "scripts", "start.ps1");
  const pidFile = join(system, "scripts", ".calisan.pids");
  const startLog = join(tmp, "logs", "start.log");
  let server: Server;
  let port = 0;

  beforeAll(async () => {
    server = createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ ok: true, coordinator: { alive: true } }));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
    mkdirSync(join(system, "scripts"), { recursive: true });
    mkdirSync(join(system, "node_modules"), { recursive: true });
    mkdirSync(join(tmp, "data", "config"), { recursive: true });
    copyFileSync(join(repoRoot, "scripts", "start.ps1"), script);
    writeFileSync(
      join(tmp, "data", "config", ".env"),
      `WEB_PORT=${port}\nLOG_DIR=${join(tmp, "logs")}\n`,
    );
  });

  afterAll(() => {
    server?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("servisler sağlıklıyken -Sessiz çağrı yeniden başlatmaz; süren başlatmayı bekler", async () => {
    // Başka bir başlatma kilidi tutuyor (ilk start.ps1 sürüyor gibi): ikinci çağrı onu bekler.
    const held = join(tmp, "held");
    const holder = ps([
      "-Command",
      `$m = New-Object System.Threading.Mutex($false, 'Local\\Mensyn-start-${port}'); [void]$m.WaitOne(); Set-Content '${held}' 1; Start-Sleep -Seconds 4`,
    ]);
    const t0 = Date.now();
    while (!existsSync(held) && Date.now() - t0 < 20_000) {
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(existsSync(held)).toBe(true);
    const second = await ps(["-File", script, "-Sessiz"]);
    await holder;
    expect(second.code).toBe(0);
    expect(second.ms).toBeGreaterThan(1500);
    expect(readFileSync(startLog, "utf8")).toContain("services already healthy; skipped");
    // durdur/yeniden başlat yoluna girmedi: pid kaydı yazılmadı, servis başlatılmadı
    expect(existsSync(pidFile)).toBe(false);
  }, 60_000);
});
