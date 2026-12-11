import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ThrottleNotifier, coordinatorText, ownerText } from "./throttle-notice";

const NOW = Date.parse("2026-11-02T10:00:00Z");
const before = (min: number) => new Date(NOW - min * 60_000).toISOString();

function setup(roles = ["calisan2", "calisan5"]) {
  const dir = mkdtempSync(join(tmpdir(), "nazik-bildirim-"));
  const write = (name: string, g: Record<string, unknown>) =>
    writeFileSync(join(dir, name), JSON.stringify({ v: 2, sirayaGiris: before(30), ...g }));
  const coordinator: { proje: string | undefined; metin: string }[] = [];
  const toMember: { rol: string; metin: string }[] = [];
  let now = NOW;
  const b = new ThrottleNotifier({
    dir,
    roles: roles,
    alive: (pid) => pid !== 99,
    now: () => now,
    coordinator: (project, text) => coordinator.push({ proje: project, metin: text }),
    toMember: (role, text) => (toMember.push({ rol: role, metin: text }), true),
  });
  return {
    dir,
    yaz: write,
    b,
    koordinatore: coordinator,
    uyeye: toMember,
    forward: (ms: number) => (now += ms),
  };
}

describe("nazik: slotu bırakan işin bildirimi", () => {
  it("yeni bırakma koordinatöre (projesiyle) ve sahibine bir kez gider", () => {
    const t = setup();
    t.yaz("1000-41.json", {
      pid: 41,
      cmd: "npm run serve:x",
      etiket: "npm run serve:x",
      rol: "calisan2",
      proje: "sistem",
      basladi: before(10),
    });
    expect(t.b.tick()).toEqual([]);
    t.yaz("1000-41.json", {
      pid: 41,
      cmd: "npm run serve:x",
      etiket: "npm run serve:x",
      rol: "calisan2",
      proje: "sistem",
      basladi: before(10),
      birakti: before(0),
      bostaMs: 4 * 60_000,
    });
    expect(t.b.tick().map((g) => g.pid)).toEqual([41]);
    expect(t.koordinatore).toEqual([
      {
        proje: "sistem",
        metin:
          'Nazik: "npm run serve:x" (Byte (calisan2) · sistem, PID 41) 4 dk used no CPU and produced no output and released the heavy-job slot; the job was not closed, the next job can start. if the command never ends, have its owner close it: nazik durdur 41',
      },
    ]);
    expect(t.uyeye).toEqual([
      {
        rol: "calisan2",
        metin:
          '[nazik] The "npm run serve:x" you started (PID 41, sistem) 4 dk used no CPU and produced no output and released the heavy-job slot (the job was not closed). If it is a test server, start it without nazik; if you are done with it, close it: nazik durdur 41',
      },
    ]);
    // tekrar etmez
    t.forward(5_000);
    expect(t.b.tick()).toEqual([]);
    expect(t.koordinatore).toHaveLength(1);
  });

  it("sahibi ölmüşse yalnız koordinatöre; Ali'nin işi ve terminali olmayan rol üyeye gitmez", () => {
    const t = setup();
    t.yaz("1-51.json", {
      pid: 51,
      cmd: "node a.mjs",
      rol: "calisan5",
      proje: "x",
      basladi: before(5),
      birakti: before(0),
      sahipOldu: true,
    });
    t.yaz("2-52.json", {
      pid: 52,
      cmd: "node b.mjs",
      rol: "calisan2",
      sahip: "kullanici",
      basladi: before(5),
      birakti: before(0),
    });
    t.yaz("3-53.json", {
      pid: 53,
      cmd: "node c.mjs",
      rol: "koordinator",
      basladi: before(5),
      birakti: before(0),
    });
    t.yaz("4-99.json", {
      pid: 99,
      cmd: "ölü",
      rol: "calisan2",
      basladi: before(5),
      birakti: before(0),
    });
    expect(t.b.tick().map((g) => g.pid)).toEqual([51, 52, 53]);
    expect(t.koordinatore).toHaveLength(3);
    expect(t.koordinatore[0]?.metin).toContain(
      "the session that started it is closed (orphaned job); close it if not needed: nazik durdur 51",
    );
    expect(t.uyeye).toEqual([]);
  });

  it("açılışta eski bırakma bildirilmez; geri alıp yeniden bırakan iş yeniden bildirilir", () => {
    const t = setup();
    const g = { pid: 61, cmd: "node uzun.mjs", rol: "calisan2", basladi: before(60) };
    t.yaz("1-61.json", { ...g, birakti: before(20) });
    expect(t.b.tick()).toEqual([]);
    t.yaz("1-61.json", g); // geri aldı
    t.b.tick();
    t.yaz("1-61.json", { ...g, birakti: before(0) });
    expect(t.b.tick().map((x) => x.pid)).toEqual([61]);
    rmSync(t.dir, { recursive: true, force: true });
  });

  it("metinler: rol yoksa başlatanı bilinmiyor", () => {
    const g = { dosya: "x", pid: 7, cmd: "node x.mjs", birakti: before(0) };
    expect(coordinatorText(g)).toContain('"node x.mjs" (starter unknown, PID 7)');
    expect(ownerText(g)).toContain("(PID 7)");
  });
});
