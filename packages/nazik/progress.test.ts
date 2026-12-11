import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blenderTotal, computeProgress, progressText, split, renderProgress } from "./progress.mjs";
import { durationText } from "./focus.mjs";

const BASE_TIME = Date.parse("2026-11-25T12:00:00Z");
const NOW = BASE_TIME + 30 * 60_000;
const iso = (t: number) => new Date(t).toISOString();

/** `n` kare yazar; i. karenin mtime'ı `zaman(i)`. */
function writeFrame(dir: string, n: number, time: (i: number) => number) {
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < n; i++) {
    const path = join(dir, `${String(i).padStart(4, "0")}.png`);
    writeFileSync(path, "");
    const t = time(i) / 1000;
    utimesSync(path, t, t);
  }
}

describe("render ilerlemesi", () => {
  it("çekim alt klasörleri: biten = bütün kareler, hız yalnız bu oturumun karelerinden (devam kipi)", () => {
    const section = mkdtempSync(join(tmpdir(), "ilerleme-"));
    const render = join(section, "render");
    // önceki oturum: s01 10 kare, dünden (hıza katılmaz); her çekim 0000'dan başlar
    writeFrame(join(render, "s01"), 10, (i) => BASE_TIME - 86_400_000 + i * 1000);
    // bu oturum: s02 5 kare, ilki açılıştan 60 sn sonra, sonra 10 sn arayla
    writeFrame(join(render, "s02"), 5, (i) => BASE_TIME + 60_000 + i * 10_000);
    // bölüm klasöründeki önizleme kareleri asıl çıktı sayılmaz
    writeFrame(join(section, "onizleme"), 40, (i) => BASE_TIME + 1000 + i);
    mkdirSync(join(section, "denetim"));
    writeFileSync(join(section, "denetim", "denetim.json"), JSON.stringify({ toplam_kare: 35 }));
    const r = renderProgress(
      {
        tur: "render",
        basladi: iso(BASE_TIME),
        cmd: `cad calistir blender/icini-gor/motor.py -- ${section} ${render} --yuzde 100`,
      },
      BASE_TIME + 60_000 + 40_000,
    );
    expect(r).toMatchObject({ bitenKare: 15, oturumKare: 5, toplamKare: 35, kareMs: 10_000 });
    // son kare BAS+100 sn; kalan 20 kare × 10 sn
    expect(r!.bitis).toBe(BASE_TIME + 100_000 + 200_000);
    expect(r!.kalanMs).toBe(200_000);
    expect(r!.klasor).toBe(join(render));
  });

  it("toplamı bilinmeyen iş: biten kare ve kare başı süre var, toplam/kalan/bitiş uydurulmaz", () => {
    const output = mkdtempSync(join(tmpdir(), "ilerleme-"));
    writeFrame(output, 4, (i) => BASE_TIME + 5_000 + i * 2_000);
    const r = renderProgress(
      {
        tur: "render",
        basladi: iso(BASE_TIME),
        cmd: `blender.exe -b sahne.blend -o ${output}/k_#### -a`,
      },
      NOW,
    );
    expect(r).toMatchObject({ bitenKare: 4, oturumKare: 4, kareMs: 2_000 });
    expect(r).not.toHaveProperty("toplamKare");
    expect(r).not.toHaveProperty("kalanMs");
    expect(r).not.toHaveProperty("bitis");
    expect(progressText(r, durationText)).toBe("4 kare bitti · kare başı 2,0 sn");
  });

  it("render olmayan ağır iş (test, derleme) ve karesiz render: ilerleme yok", () => {
    const d = mkdtempSync(join(tmpdir(), "ilerleme-"));
    writeFrame(d, 3, (i) => BASE_TIME + i * 1000);
    expect(
      renderProgress({ tur: "test", basladi: iso(BASE_TIME), cmd: `npm test ${d}` }, NOW),
    ).toBe(undefined);
    expect(renderProgress({ basladi: iso(BASE_TIME), cmd: `npm run build ${d}` }, NOW)).toBe(
      undefined,
    );
    const idle = mkdtempSync(join(tmpdir(), "ilerleme-"));
    expect(
      renderProgress(
        { tur: "render", basladi: iso(BASE_TIME), cmd: `ffmpeg -i x.mp4 ${idle}` },
        NOW,
      ),
    ).toBe(undefined);
  });

  it("Blender -s/-e toplamı; -- sonrası betik argümanı sayılmaz", () => {
    expect(blenderTotal(split('"C:/B/blender.exe" -b a.blend -s 10 -e 249 -a'))).toBe(240);
    expect(blenderTotal(split("blender -b a.blend -f 1 -f 2"))).toBe(2);
    expect(blenderTotal(split("blender -b -P x.py -- -s 1 -e 50"))).toBe(undefined);
    expect(blenderTotal(split("cad calistir x.py -s 1 -e 9"))).toBe(undefined);
  });

  it("biten toplamı aşarsa toplam yok sayılır; duraklatılan işte kalan hesaplanmaz", () => {
    const k = [0, 1, 2].map((i) => ({ mtime: BASE_TIME + 1000 + i * 1000 }));
    expect(computeProgress(k, BASE_TIME, 2, NOW)).not.toHaveProperty("toplamKare");
    const d = computeProgress(k, BASE_TIME, 10, NOW, true)!;
    expect(d.toplamKare).toBe(10);
    expect(d).not.toHaveProperty("kalanMs");
    // geride kalmış tahmin şimdiden önce bitmez
    const g = computeProgress(k, BASE_TIME, 4, NOW)!;
    expect(g.bitis).toBe(NOW);
    expect(g.kalanMs).toBe(0);
  });

  it("metin: biten/toplam, kare başı, kalan ve bitiş saati", () => {
    const end = Date.parse("2026-11-25T14:05:00Z");
    const m = progressText(
      {
        bitenKare: 412,
        oturumKare: 300,
        toplamKare: 1320,
        kareMs: 5_400,
        kalanMs: 82 * 60_000,
        bitis: end,
      },
      durationText,
    );
    const clockText = new Date(end).toLocaleTimeString("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    expect(m).toBe(`412/1320 kare · kare başı 5,4 sn · kalan ~1 sa 22 dk (bitiş ~${clockText})`);
  });
});
