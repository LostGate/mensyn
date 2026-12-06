import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GET, POST } from "./route";

// THROTTLE_QUEUE test başına geçici klasör (vitest.ortam.mts)
const dir = () => process.env.THROTTLE_QUEUE!;
let counter = 0;
const entry = (g: Record<string, unknown>) => {
  mkdirSync(dir(), { recursive: true });
  writeFileSync(
    join(dir(), `${Date.now() + counter++}-${g.pid}.json`),
    JSON.stringify({ v: 2, ...g }),
  );
};
const now = () => new Date().toISOString();

describe("/api/throttle/jobs", () => {
  afterEach(() => rmSync(dir(), { recursive: true, force: true }));

  it("GET sırayı rol adıyla döner (Ali'nin işi 'Sen'); ölü giriş yok", async () => {
    entry({
      pid: process.pid,
      cmd: "npm run build",
      rol: "calisan2",
      proje: "sistem",
      sirayaGiris: now(),
      basladi: now(),
    });
    entry({ pid: process.ppid, cmd: "npm run test:f5", sahip: "kullanici", sirayaGiris: now() });
    entry({ pid: 2 ** 30, cmd: "ölü", sirayaGiris: now() });
    const v = await GET().json();
    expect(v.slot).toBeGreaterThanOrEqual(1);
    expect(
      v.calisan.map((g: { sahipAdi: string; etiket: string }) => [g.sahipAdi, g.etiket]),
    ).toEqual([["Byte", "npm run build"]]);
    expect(v.sirada.map((g: { sahipAdi: string }) => g.sahipAdi)).toEqual(["Sen"]);
    expect(JSON.stringify(v)).not.toContain("ölü");
  });

  it("POST durdur: sırada olmayan PID'e dokunmaz (404), bozuk gövde 400", async () => {
    const foreign = spawn(process.execPath, ["-e", "setInterval(()=>{},1e9)"], {
      stdio: "ignore",
      windowsHide: true,
    });
    try {
      const r = await POST(
        new Request("http://x", { method: "POST", body: JSON.stringify({ durdur: foreign.pid }) }),
      );
      expect(r.status).toBe(404);
      expect(foreign.exitCode).toBeNull();
      expect((await POST(new Request("http://x", { method: "POST", body: "{bozuk" }))).status).toBe(
        400,
      );
    } finally {
      foreign.kill();
    }
  });
});
