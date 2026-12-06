import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { heavyTaskStatus, heavyTaskText } from "./heavy-job-status";

const NOW = Date.parse("2026-11-02T02:18:00Z");
const before = (min: number) => new Date(NOW - min * 60_000).toISOString();

function order(entries: Record<string, unknown>[]) {
  const dir = mkdtempSync(join(tmpdir(), "agir-is-"));
  entries.forEach((g, i) =>
    writeFileSync(join(dir, `${1000 + i}-${g.pid}.json`), JSON.stringify({ v: 2, ...g })),
  );
  return dir;
}

describe("ekip durum: ağır iş bölümü", () => {
  it("çalışan iş (sahibi, projesi, süresi), sıradakiler ve odak modu; ölü giriş yazılmaz", () => {
    const dir = order([
      {
        pid: 11,
        cmd: "cad calistir C:/workspace/.calisma/calisan5/video-deposu/blender/icini-gor/motor.py -- x",
        etiket: "cad calistir motor.py",
        rol: "calisan5",
        proje: "video-deposu",
        tur: "render",
        sirayaGiris: before(30),
        basladi: before(18),
        duraklatildi: before(1),
        duraklatan: "odak modu: Ali test ediyor",
      },
      { pid: 12, cmd: "npm run build", rol: "calisan2", proje: "sistem", sirayaGiris: before(6) },
      {
        pid: 13,
        cmd: "npm run test:f5",
        etiket: "npm run test:f5",
        sahip: "kullanici",
        oncelik: 2,
        proje: "cad-projesi",
        sirayaGiris: before(4),
      },
      { pid: 99, cmd: "ölü iş", sirayaGiris: before(50) },
    ]);
    const a = heavyTaskStatus({
      dir,
      slot: 1,
      alive: (pid) => pid !== 99,
      odak: {
        acik: true,
        bitis: new Date(NOW + 22 * 60_000).toISOString(),
        kalanMs: 22 * 60_000,
        acan: "koordinator",
      },
    });
    const text = heavyTaskText(a, NOW);
    const lines = text.split("\n");
    expect(lines[0]).toBe("Heavy-job queue (slot 1/1):");
    expect(lines[1]).toBe(
      "- paused (odak modu: Ali test ediyor): cad calistir motor.py · Bolt (calisan5) · video-deposu · for 18 dk · PID 11",
    );
    // Ali'nin işi öncelikli: build'in önünde
    expect(lines[2]).toBe(
      "- #2 in queue: npm run test:f5 · Ali · cad-projesi · waiting 4 dk · top priority · PID 13",
    );
    expect(lines[3]).toBe(
      "- #3 in queue: npm run build · Byte (calisan2) · sistem · waiting 6 dk · PID 12",
    );
    expect(lines[4]).toMatch(
      /^Focus mode: ON · 22 dk left · ends \d\d:\d\d · opened by: koordinator \(renders pause, only Ali's job runs\)$/,
    );
    expect(text).not.toContain("ölü iş");
  });

  it("boş sıra ve kapalı odak; eski girişte etiket komuttan, rol yoksa 'başlatanı bilinmiyor'", () => {
    expect(heavyTaskText({ sira: [], slot: 1, odak: { acik: false } }, NOW)).toBe(
      "Heavy-job queue (slot 0/1):\n- empty: no running or waiting heavy job\nFocus mode: off",
    );
    const dir = order([
      {
        pid: 21,
        cmd: "sh -c npx electron-vite build && cd ../web",
        sirayaGiris: before(3),
        basladi: before(2),
      },
    ]);
    const text = heavyTaskText(
      heavyTaskStatus({ dir, slot: 1, alive: () => true, odak: { acik: false } }),
      NOW,
    );
    expect(text).toContain(
      "- running: npx electron-vite build · starter unknown · project unknown · for 2 dk · PID 21",
    );
  });

  it("slotu uzun tutan ve boştaki iş işaretlenir; slotu bırakan iş ayrı satırda kapatma komutuyla", () => {
    const dir = order([
      {
        pid: 31,
        cmd: "npm run test:yuk",
        rol: "calisan4",
        proje: "sistem",
        sirayaGiris: before(50),
        basladi: before(45),
        bostaBasi: before(3),
      },
      {
        pid: 32,
        cmd: "npm run serve:eski",
        etiket: "npm run serve:eski",
        rol: "calisan2",
        proje: "sistem",
        sirayaGiris: before(20),
        basladi: before(19),
        birakti: before(2),
        bostaMs: 4 * 60_000,
      },
      {
        pid: 33,
        cmd: "node bekle.mjs",
        proje: "cad-projesi",
        sirayaGiris: before(15),
        basladi: before(14),
        birakti: before(1),
        bostaMs: 60_000,
        sahipOldu: true,
      },
    ]);
    const a = heavyTaskStatus({ dir, slot: 1, alive: () => true, odak: { acik: false } });
    expect(a.sira.map((g) => g.pid)).toEqual([31]);
    const lines = heavyTaskText(a, NOW).split("\n");
    expect(lines[0]).toBe("Heavy-job queue (slot 1/1):");
    expect(lines[1]).toBe(
      "- running: npm run test:yuk · Luna (calisan4) · sistem · for 45 dk · has held the slot for a long time · 3 dk idle (no CPU, no output) · PID 31",
    );
    expect(lines[2]).toBe(
      "- released the slot (2 dk ago): npm run serve:eski · Byte (calisan2) · sistem · 4 dk used no CPU and produced no output; job not closed, does not count against the slot · to close it: nazik durdur 32",
    );
    expect(lines[3]).toBe(
      "- released the slot (1 dk ago): node bekle.mjs · starter unknown · cad-projesi · 1 dk used no CPU and produced no output, the session that started it is closed; job not closed, does not count against the slot · to close it: nazik durdur 33",
    );
  });
});

describe("ekip durum: render kare ilerlemesi", () => {
  it("çalışan render satırına biten/toplam kare ve bitiş; sıradaki iş yalnız bekleme süresiyle", () => {
    const dir = order([
      {
        pid: 41,
        cmd: "cad calistir motor.py -- C:/x/render",
        etiket: "cad calistir motor.py",
        rol: "calisan5",
        proje: "video-deposu",
        tur: "render",
        sirayaGiris: before(20),
        basladi: before(20),
      },
      {
        pid: 42,
        cmd: "npm test",
        rol: "calisan2",
        proje: "sistem",
        tur: "test",
        sirayaGiris: before(5),
      },
    ]);
    const end = NOW + 82 * 60_000;
    const a = heavyTaskStatus({
      dir,
      slot: 1,
      alive: () => true,
      odak: { acik: false },
      ilerleme: (g) =>
        g.tur === "render"
          ? {
              bitenKare: 412,
              oturumKare: 300,
              toplamKare: 1320,
              kareMs: 5_400,
              kalanMs: 82 * 60_000,
              bitis: end,
            }
          : undefined,
    });
    const hour = new Date(end).toLocaleTimeString("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    const lines = heavyTaskText(a, NOW).split("\n");
    expect(lines[1]).toBe(
      `- running: cad calistir motor.py · Bolt (calisan5) · video-deposu · 412/1320 kare · kare başı 5,4 sn · kalan ~1 sa 22 dk (bitiş ~${hour}) · for 20 dk · PID 41`,
    );
    expect(lines[2]).toBe(
      "- #2 in queue: npm test · Byte (calisan2) · sistem · waiting 5 dk · PID 42",
    );
  });

  it("render olmayan çalışan iş (test) eskisi gibi: kare bilgisi yok", () => {
    const dir = order([
      {
        pid: 51,
        cmd: "npm test",
        rol: "calisan2",
        proje: "sistem",
        tur: "test",
        sirayaGiris: before(4),
        basladi: before(4),
      },
    ]);
    const a = heavyTaskStatus({ dir, slot: 1, alive: () => true, odak: { acik: false } });
    expect(a.sira[0]).not.toHaveProperty("ilerleme");
    expect(heavyTaskText(a, NOW).split("\n")[1]).toBe(
      "- running: npm test · Byte (calisan2) · sistem · for 4 dk · PID 51",
    );
  });
});
