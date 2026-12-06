import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { readHistory, writeToHistory, signature, recentFinished, estimates } from "./history.mjs";
import { panelData } from "./panel.mjs";

const NOW = Date.parse("2026-11-02T14:00:00Z");
const iso = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function setup(entries: Record<string, unknown>[], history: Record<string, unknown>[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "panel-"));
  entries.forEach((g, i) =>
    writeFileSync(join(dir, `${1000 + i}-${g.pid}.json`), JSON.stringify({ v: 2, ...g })),
  );
  const historyPath = join(dir, "gecmis.jsonl");
  writeFileSync(historyPath, history.map((x) => JSON.stringify(x)).join("\n"));
  return { dir, historyPath };
}
const common = { now: NOW, slot: 1, isAlive: (p: number) => p !== 99, odak: { acik: false } };

describe("süre geçmişi", () => {
  it("imza tür · proje · adın ilk 3 sözcüğü; tahmin son 10 başarılı koşunun medyanı", () => {
    expect(signature({ tur: "render", proje: "x", etiket: "cad calistir Motor.py --hizli" })).toBe(
      "render·x·cad calistir motor.py",
    );
    expect(signature({ etiket: "npm run build" })).toBe("is·-·npm run build");
    const k = [
      ...[100, 900, 200, 300].map((s) => ({ imza: "a", sureMs: s, kod: 0 })),
      { imza: "a", sureMs: 99_999, kod: 1 }, // başarısız sayılmaz
      ...Array.from({ length: 12 }, (_, i) => ({ imza: "b", sureMs: (i + 1) * 1000, kod: 0 })),
    ];
    const t = estimates(k);
    expect(t.get("a")).toEqual({ tahminMs: 250, kosu: 4 });
    // yalnız son 10: 3..12 sn → medyan 7,5 sn
    expect(t.get("b")).toEqual({ tahminMs: 7500, kosu: 10 });
  });

  it("hiç başarılı koşusu olmayan imzada düşen koşuların süresi tahmin olur (dusen işaretli)", () => {
    const t = estimates([
      { imza: "gunluk", sureMs: 1_139_766, kod: 1 },
      { imza: "gunluk", sureMs: 0, kod: 1 }, // süresiz kayıt sayılmaz
      { imza: "x", sureMs: 500, kod: 1 },
      { imza: "x", sureMs: 900, kod: 0 }, // başarılı varsa düşen kullanılmaz
    ]);
    expect(t.get("gunluk")).toEqual({ tahminMs: 1_139_766, kosu: 1, dropped: true });
    expect(t.get("x")).toEqual({ tahminMs: 900, kosu: 1 });
  });

  it("sonBitenler: bitiş damgalı son n kayıt, en yeni önce", () => {
    const k = [1, 2, 3, 4].map((i) => ({
      imza: "a",
      etiket: `is${i}`,
      sureMs: i,
      kod: 0,
      bitti: iso(10 - i),
    }));
    expect(
      recentFinished([...k, { imza: "y", sureMs: 5 }], 2).map((x: { etiket: string }) => x.etiket),
    ).toEqual(["is4", "is3"]);
  });

  it("gecmiseYaz imzayla satır ekler; bozuk satır okunurken atlanır", () => {
    const path = join(mkdtempSync(join(tmpdir(), "gecmis-")), "g.jsonl");
    writeToHistory({ etiket: "npm run build", proje: "sistem", sureMs: 5000, kod: 0 }, path);
    writeFileSync(path, `${readFileSync(path, "utf8")}{bozuk\n`);
    writeToHistory({ etiket: "npm run build", proje: "sistem", sureMs: 7000, kod: 0 }, path);
    expect(readHistory(path).map((x: { imza: string; sureMs: number }) => [x.imza, x.sureMs])).toEqual(
      [
        ["is·sistem·npm run build", 5000],
        ["is·sistem·npm run build", 7000],
      ],
    );
  });
});

describe("Arkada ne var paneli verisi", () => {
  it("çalışan iş: süre, geçmişten tahmin ve kalan; sıradakilerin başlama tahmini birikir", () => {
    const { dir, historyPath } = setup(
      [
        {
          pid: 1,
          cmd: "cad calistir motor.py",
          rol: "calisan4",
          proje: "og",
          tur: "render",
          sirayaGiris: iso(20),
          basladi: iso(18),
        },
        {
          pid: 2,
          cmd: "npx electron-vite build",
          rol: "calisan2",
          proje: "sistem",
          oncelik: 1,
          sirayaGiris: iso(6),
        },
        { pid: 4, cmd: "node uzun.mjs", sirayaGiris: iso(9) },
        { pid: 3, cmd: "npm run typecheck", rol: "calisan1", proje: "gc", sirayaGiris: iso(5) },
        { pid: 99, cmd: "ölü", sirayaGiris: iso(1) },
      ],
      [
        ...[30, 31, 29].map((m) => ({
          imza: "render·og·cad calistir motor.py",
          sureMs: m * 60_000,
          kod: 0,
        })),
        { imza: "is·sistem·npx electron-vite build", sureMs: 180_000, kod: 0 },
      ],
    );
    const v = panelData({ ...common, dir, historyPath: historyPath });
    expect(v.calisan).toEqual([
      expect.objectContaining({
        pid: 1,
        etiket: "cad calistir motor.py",
        durum: "calisiyor",
        sureMs: 18 * 60_000,
        tahminMs: 30 * 60_000,
        kosu: 3,
        kalanMs: 12 * 60_000,
      }),
    ]);
    expect(v.sirada.map((g) => [g.pid, g.yer, g.basliyorMs])).toEqual([
      [2, 2, 12 * 60_000], // öncelikli önde; render bitince
      [4, 3, 15 * 60_000], // + build ~3 dk
      [3, 4, undefined], // node uzun.mjs'nin tahmini yok: bilinmez
    ]);
    expect(v.sirada[0]!.beklemeMs).toBe(6 * 60_000);
    expect(JSON.stringify(v)).not.toContain("ölü");
  });

  it("tahmin aşılınca kalan yazılmaz; duraklatılmış işte başlama tahmini yok; bırakan iş ayrı listede", () => {
    const { dir, historyPath } = setup(
      [
        {
          pid: 1,
          cmd: "npm run build",
          proje: "s",
          sirayaGiris: iso(9),
          basladi: iso(8),
          duraklatildi: iso(1),
          duraklatan: "odak modu",
        },
        {
          pid: 2,
          cmd: "npm run serve:x",
          rol: "calisan6",
          sirayaGiris: iso(30),
          basladi: iso(29),
          birakti: iso(2),
          bostaMs: 240_000,
        },
        { pid: 3, cmd: "npm test", sirayaGiris: iso(1) },
      ],
      [{ imza: "is·s·npm run build", sureMs: 5 * 60_000, kod: 0 }],
    );
    const v = panelData({ ...common, dir, historyPath: historyPath });
    expect(v.calisan[0]).toMatchObject({
      durum: "duraklatildi",
      duraklatan: "odak modu",
      tahminMs: 300_000,
    });
    expect(v.calisan[0]!.kalanMs).toBeUndefined();
    expect(v.sirada[0]!.basliyorMs).toBeUndefined();
    expect(v.birakilan).toEqual([
      expect.objectContaining({
        pid: 2,
        etiket: "npm run serve:x",
        rol: "calisan6",
        bostaMs: 240_000,
      }),
    ]);
  });
});

describe("panel: render kare ilerlemesi", () => {
  it("çalışan render işinde ilerleme gelir ve kalan süre geçmiş tahmininden değil karelerden alınır", () => {
    const { dir, historyPath } = setup(
      [
        {
          pid: 7,
          cmd: "cad calistir motor.py",
          tur: "render",
          sirayaGiris: iso(20),
          basladi: iso(20),
        },
      ],
      [{ imza: "render·-·cad calistir motor.py", sureMs: 60 * 60_000, kod: 0 }],
    );
    const progress = {
      bitenKare: 10,
      oturumKare: 10,
      toplamKare: 40,
      kareMs: 60_000,
      kalanMs: 1_800_000,
      bitis: NOW + 1_800_000,
    };
    const v = panelData({ ...common, dir, historyPath: historyPath, ilerleme: () => progress });
    expect(v.calisan[0].ilerleme).toEqual(progress);
    expect(v.calisan[0].kalanMs).toBe(1_800_000);
    const none = panelData({ ...common, dir, historyPath: historyPath, ilerleme: () => undefined });
    expect(none.calisan[0]).not.toHaveProperty("ilerleme");
  });
});
