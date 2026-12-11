import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ClosingMarker } from "../shutdown";
import type { StatusView } from "./awareness-run";
import { existsSync, writeFileSync } from "node:fs";
import {
  SHUTDOWN_REMINDER,
  SHUTDOWN_MESSAGE,
  SHUTDOWN_GIVE_UP_MESSAGE,
  ShutdownError,
  shutdownNotificationText,
  shutdownText,
  shutDown,
  type ShutdownDependency,
} from "./shutdown-command";

const root = mkdtempSync(join(tmpdir(), "ws-kapanis-komut-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

type Member = StatusView["uyeler"][number];
const member = (id: string, status: Member["durum"], lastActivity: number): Member => ({
  id,
  label: id.toUpperCase(),
  durum: status,
  sonEtkinlik: new Date(lastActivity).toISOString(),
  isler: [],
});

function setup(
  scenario: (t: number) => Member[],
  o: { bekleMs?: number; sendOk?: boolean } & Partial<ShutdownDependency> = {},
) {
  const hour = { t: 1_000_000 };
  const incoming: [string, string][] = [];
  const path = join(root, `isaret-${Math.random()}.json`);
  const p = shutDown({
    durum: () => ({
      guncellendi: new Date(hour.t).toISOString(),
      bagli: true,
      uyeler: scenario(hour.t),
      uyarilar: [],
      sonGuncelleme: null,
      sonOlaylar: [],
      kalici: {} as StatusView["kalici"],
    }),
    sunucu: () => "100@A",
    gonder: (id, text) => {
      incoming.push([id, text]);
      return Promise.resolve(o.sendOk ?? true);
    },
    devirNotu: (id) => id === "calisan1",
    markPath: path,
    ...o,
    bekleMs: o.bekleMs ?? 120_000,
    now: () => hour.t,
    sleep: (ms) => {
      hour.t += ms;
      return Promise.resolve();
    },
  });
  return { p, gelen: incoming, yol: path, saat: hour };
}

describe("ekip kapanis", () => {
  it("yalnız çalışan üyeye mesaj; boşa düşen hazır, düşmeyen süre dolunca hazır değil; işaret yazılır", async () => {
    const head = 1_000_000;
    const {
      p,
      gelen: incoming,
      yol: path,
    } = setup((t) => [
      member("koordinator", "calisiyor", t),
      // calisan1: 15 sn sonra işi bırakıp boşa düşer
      t - head < 15_000
        ? member("calisan1", "calisiyor", t)
        : member("calisan1", "bosta", head + 15_000),
      member("calisan2", "calisiyor", t), // hiç bitmez
      member("calisan3", "bosta", head - 60_000), // boşta: dokunulmaz
      member("calisan4", "onay", head), // izin istemi: yazılmaz
    ]);
    const c = await p;
    expect(incoming).toEqual([
      ["calisan1", SHUTDOWN_MESSAGE],
      ["calisan2", SHUTDOWN_MESSAGE],
    ]);
    expect(c.sonuclar).toMatchObject([
      { id: "calisan1", label: "CALISAN1", hazir: true, devirNotu: true, durum: "hazir" },
      {
        id: "calisan2",
        label: "CALISAN2",
        hazir: false,
        devirNotu: false,
        neden: "time ran out, still working",
        durum: "takildi",
      },
      {
        id: "calisan4",
        label: "CALISAN4",
        hazir: false,
        devirNotu: false,
        neden: "waiting for a permission prompt",
      },
    ]);
    expect(c.bekleme).toBeGreaterThanOrEqual(120_000);
    expect(c.bekleme).toBeLessThan(125_000);
    const mark = JSON.parse(readFileSync(path, "utf8")) as ClosingMarker;
    expect(mark.sunucu).toBe("100@A");
    expect(shutdownNotificationText(c)).toMatch(
      /^Shutdown preparation finished: 1\/3 members ready/,
    );
    expect(mark.uyeler.map((u) => [u.id, u.hazir])).toEqual([
      ["calisan1", true],
      ["calisan2", false],
      ["calisan4", false],
    ]);
    const text = shutdownText(c);
    expect(text).toContain("Shutdown: 1/3 members ready");
    expect(text).toContain("CALISAN2 (@calisan2): NOT READY (time ran out, still working)");
  });

  it("herkes hazır olunca beklemeden biter; mesaj işlenmeden görünen boşluk hazır sayılmaz", async () => {
    const head = 1_000_000;
    // Mesaj anında bir an boşta görünür (eski etkinlik), sonra çalışır ve 9 sn'de biter.
    const { p } = setup((t) => {
      const g = t - head;
      if (g === 0) return [member("calisan1", "calisiyor", head)];
      if (g < 9_000) return [member("calisan1", "bosta", head - 1)];
      if (g < 12_000) return [member("calisan1", "calisiyor", t)];
      return [member("calisan1", "bosta", head + 12_000)];
    });
    const c = await p;
    expect(c.sonuclar[0]!.hazir).toBe(true);
    expect(c.bekleme).toBeLessThan(25_000);
  });

  it("çalışan üye yoksa hemen işaret yazar", async () => {
    const { p, gelen: incoming } = setup(() => [member("calisan1", "bosta", 0)]);
    const c = await p;
    expect(incoming).toEqual([]);
    expect(c.isaret!.uyeler).toEqual([]);
    expect(shutdownText(c)).toContain("No working members");
  });

  it("bağlı değilse hata", async () => {
    await expect(
      shutDown({
        durum: () => null,
        sunucu: () => null,
        gonder: () => Promise.resolve(true),
        devirNotu: () => null,
        markPath: join(root, "x.json"),
      }),
    ).rejects.toBeInstanceOf(ShutdownError);
  });
  // Mesajdan 15 sn sonra boşa düşen tek üye.
  const finished = (head: number) => (t: number) => [
    t - head < 15_000
      ? member("calisan1", "calisiyor", t)
      : member("calisan1", "bosta", head + 15_000),
  ];

  it("devir notu yoksa bir kez hatırlatır; yazınca hazır", async () => {
    const head = 1_000_000;
    const outgoing: string[] = [];
    let reminder = 0;
    const { p } = setup(
      (t) => {
        if (!reminder && outgoing.includes(SHUTDOWN_REMINDER)) reminder = t;
        // Hatırlatmadan sonra 10 sn çalışıp notu yazar ve boşa düşer.
        if (reminder && t - reminder < 10_000) return [member("calisan1", "calisiyor", t)];
        if (reminder) return [member("calisan1", "bosta", reminder + 10_000)];
        return finished(head)(t);
      },
      {
        gonder: (_id, m) => {
          outgoing.push(m);
          return Promise.resolve(true);
        },
        devirNotu: () => reminder > 0,
        kirli: () => false,
      },
    );
    const c = await p;
    expect(outgoing).toEqual([SHUTDOWN_MESSAGE, SHUTDOWN_REMINDER]);
    expect(c.sonuclar[0]).toMatchObject({ hazir: true, durum: "hazir", devirNotu: true });
    expect(c.bekleme).toBeLessThan(60_000);
  });

  it("hatırlatmaya rağmen eksikse eksik (hazır değil); commit'lenmemişse nedeni commit", async () => {
    const outgoing: string[] = [];
    let h = 0;
    const { p } = setup(
      (t) => {
        if (!h && outgoing.includes(SHUTDOWN_REMINDER)) h = t;
        // Hatırlatmayı alır, kısa çalışır ama commit'lemeden boşa düşer.
        if (h)
          return [
            member("calisan1", t - h < 5_000 ? "calisiyor" : "bosta", Math.min(t, h + 5_000)),
          ];
        return finished(1_000_000)(t);
      },
      {
        gonder: (_id, m) => {
          outgoing.push(m);
          return Promise.resolve(true);
        },
        devirNotu: () => true,
        kirli: () => true,
      },
    );
    const c = await p;
    expect(outgoing).toEqual([SHUTDOWN_MESSAGE, SHUTDOWN_REMINDER]);
    expect(c.sonuclar[0]).toMatchObject({
      hazir: false,
      durum: "eksik",
      kirli: true,
      neden: "left unsaved files",
    });
    expect(shutdownNotificationText(c)).toContain("0/1");
  });

  it("worktree'si olmayan üyede not ve commit aranmaz", async () => {
    const { p, gelen: incoming } = setup(finished(1_000_000), {
      workExists: () => false,
      devirNotu: () => false,
      kirli: () => true,
    });
    const c = await p;
    expect(incoming).toHaveLength(1);
    expect(c.sonuclar[0]).toMatchObject({ hazir: true, durum: "hazir" });
    expect(shutdownNotificationText(c)).toMatch(/^Shutdown preparation: you can shut down/);
  });

  it("vazgeçilince mesaj alanlar işine döner, işaret yazılmaz, ilerleme vazgecildi", async () => {
    const stages: string[] = [];
    let cancel = false;
    const {
      p,
      gelen: incoming,
      yol: path,
    } = setup((t) => [member("calisan1", "calisiyor", t)], {
      iptal: () => cancel,
      ilerleme: (_u, a) => {
        stages.push(a);
        if (stages.length === 3) cancel = true;
      },
    });
    writeFileSync(path, "{}");
    const c = await p;
    expect(c.vazgecildi).toBe(true);
    expect(c.isaret).toBeNull();
    expect(existsSync(path)).toBe(false);
    expect(incoming.map(([, m]) => m)).toEqual([SHUTDOWN_MESSAGE, SHUTDOWN_GIVE_UP_MESSAGE]);
    expect(stages.at(-1)).toBe("vazgecildi");
    expect(shutdownText(c)).toContain("cancelled");
  });
});
