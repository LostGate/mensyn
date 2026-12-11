// konsol-kopmasi.test.ts'in senaryosu, vitest işçisinin dışında ayrı bir node sürecinde çalışır:
// konsolları öldürmek vitest işçisini node-pty'nin yerel kodunda düşürebiliyordu (0xC0000005,
// 2026-10-20). Sonuç tek satır olarak yazılır: "SONUC <json>"; denetimleri test yapar.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { terminalRoleList } from "@workspace/shared";
import type { Logger } from "../../logger";
import { processAlive } from "../terminal-server";
import { TeamTerminals } from "../terminals";

async function wait<T>(fn: () => T | undefined | null | false, ms = 30_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Bu sürecin açtığı conpty konsolları (yalnız kendi çocuklarımız). */
function myConsoles(): number[] {
  const out = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} AND Name='conhost.exe'" | ` +
        `Where-Object { $_.CommandLine -match '--headless' } | ForEach-Object { $_.ProcessId }`,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  return out
    .split(/\r?\n/)
    .map((l) => Number(l.trim()))
    .filter((n) => n > 0);
}

const tmp = mkdtempSync(join(tmpdir(), "ws-konsol-kopmasi-"));
process.env.WORKSPACE_CLAUDE_EXE = process.execPath;
process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([
  join(import.meta.dirname, "fake-claude.mjs"),
]);
const warnings: string[] = [];
const infos: { role?: string; resume?: boolean; msg: string }[] = [];
const log = {
  info: (o: { role?: string; resume?: boolean }, msg: string) => infos.push({ ...o, msg }),
  warn: (_o: unknown, msg: string) => warnings.push(msg),
  error: () => {},
  debug: () => {},
} as unknown as Logger;
const team = new TeamTerminals(tmp, join(tmp, "veri"), log, join(tmp, "projeler"));
team.disconnectAgainMs = 200;

let result: Record<string, unknown>;
try {
  const pids = new Map<string, number>();
  for (const r of terminalRoleList()) {
    team.get(r.id)!.connect((e) => {
      const m = e.t === "o" ? /SAHTE-CLAUDE \S+ pid=(\d+)/.exec(e.d) : null;
      if (m) pids.set(r.id, Number(m[1]));
    });
  }
  team.startAll();
  await wait(() => pids.size === terminalRoleList().length);
  const first = new Map(pids);
  const consoles = await wait(() => {
    const k = myConsoles();
    return k.length >= terminalRoleList().length && k;
  });
  for (const k of consoles) {
    try {
      process.kill(k);
    } catch {
      // zaten kapalı
    }
  }
  // Her rol yeni süreçle (sürdürülen oturum) açılır; eski süreç yaşamaz.
  await wait(() => terminalRoleList().every((r) => pids.get(r.id) !== first.get(r.id)), 45_000);
  result = {
    roles: terminalRoleList().map((r) => r.id),
    acik: terminalRoleList()
      .filter((r) => team.get(r.id)!.open)
      .map((r) => r.id),
    eskiYasayan: terminalRoleList()
      .filter((r) => processAlive(first.get(r.id)!))
      .map((r) => r.id),
    surdurulen: infos
      .filter((b) => b.msg === "terminal opened" && b.resume === true)
      .map((b) => b.role),
    // eski günlükler Türkçe satır içerebilir
    beklenmedik: warnings.filter(
      (u) => u.startsWith("unexpected exit") || u.startsWith("beklenmedik kapanma"),
    ).length,
  };
} catch (e) {
  result = { hata: String(e) };
}
team.stopAll();
process.stdout.write(`SONUC ${JSON.stringify(result)}\n`);
try {
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
} catch {
  // Windows klasörü bir süre tutabilir; geçici klasör
}
process.exit(0);
