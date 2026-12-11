import { describe, expect, it } from "vitest";
import { STATUS, type FaceStatus } from "./face-state";
import { statusIcon } from "./face-engine";
import { BREATH, POSE_FIELDS, pose, poseDifference, type Pose } from "./face-pose";

const STATES = Object.keys(STATUS) as FaceStatus[];
/** Bir hâlin sürekli döngüsünden örnekler (giriş hareketi bittikten sonra, iki soluk boyunca). */
const examples = (d: FaceStatus, idle = false, seed = 0) =>
  Array.from({ length: 96 }, (_, i) => pose(d, i * 0.08, 5 + i * 0.08, seed, idle));
const interval = (o: Pose[], get: (p: Pose) => number) =>
  Math.max(...o.map(get)) - Math.min(...o.map(get));

describe("3B karakter pozları", () => {
  it("her hâlin sonlu ve makul sınırlarda bir pozu var", () => {
    for (const d of STATES)
      for (const p of examples(d)) {
        for (const k of POSE_FIELDS) expect(Number.isFinite(p[k]), `${d}.${k}`).toBe(true);
        expect(p.y, d).toBeGreaterThanOrEqual(0);
        expect(p.comel, d).toBeLessThanOrEqual(1);
        expect(p.ez, d).toBeGreaterThan(0.8);
        expect(p.ez, d).toBeLessThan(1.25);
        expect(p.gozBoy, d).toBeGreaterThan(0.05);
        expect(p.gozBoy, d).toBeLessThan(1.4);
        expect(Math.abs(p.bakisX), d).toBeLessThanOrEqual(1);
        expect(Math.abs(p.bakisY), d).toBeLessThanOrEqual(1);
        // Yüz her hâlde bakana dönük kalır (ifade gözlerden okunur).
        expect(Math.abs(p.don), d).toBeLessThan(0.6);
        for (const a of p.foot) expect(a, d).toBeGreaterThanOrEqual(0);
      }
  });

  it("her hâl ötekilerden pozuyla ya da rozet simgesiyle ayırt edilir", () => {
    for (const a of STATES)
      for (const b of STATES) {
        if (a >= b) continue;
        // Döngünün her anında en az biri farklı: durağan poz farkı ya da simge.
        const diff = poseDifference(pose(a, 0, 9, 0, true), pose(b, 0, 9, 0, true));
        expect(diff > 0.15 || statusIcon(a) !== statusIcon(b), `${a} ~ ${b}`).toBe(true);
      }
  });

  it("simgesiz hâller (boşta, uyku) yalnız pozla ayrılır", () => {
    expect(statusIcon("bosta")).toBeNull();
    expect(statusIcon("uyku")).toBeNull();
    expect(
      poseDifference(pose("bosta", 0, 9, 0, true), pose("uyku", 0, 9, 0, true)),
    ).toBeGreaterThan(1);
  });

  it("az hareket tercihinde poz zamanla değişmez", () => {
    for (const d of STATES)
      expect(poseDifference(pose(d, 0, 0, 3, true), pose(d, 7.3, 7.3, 3, true)), d).toBe(0);
  });

  it("sürekli döngü sakindir: gövde yerinde durur, yalnız soluk ve küçük vurgu kalır", () => {
    for (const d of STATES)
      for (const seed of [0, 3]) {
        const o = examples(d, false, seed);
        const name = `${d}/${seed}`;
        // Zıplama, ayak vurma, çömelme döngüde yok.
        expect(Math.max(...o.map((p) => p.y)), name).toBe(0);
        expect(
          interval(o, (p) => Math.max(...p.foot)),
          name,
        ).toBe(0);
        expect(
          interval(o, (p) => p.comel),
          name,
        ).toBe(0);
        // Gövde: soluk ≤ %5 ezilme, eğilme ve yatma ≤ 0,08 rad, dönüş ≤ 0,3 rad; kollar ≤ 0,25 rad.
        expect(
          interval(o, (p) => p.ez),
          name,
        ).toBeLessThan(0.05);
        expect(
          interval(o, (p) => p.one),
          name,
        ).toBeLessThan(0.001);
        expect(
          interval(o, (p) => p.yana),
          name,
        ).toBeLessThanOrEqual(0.08);
        expect(
          interval(o, (p) => p.don),
          name,
        ).toBeLessThanOrEqual(0.3);
        expect(
          interval(o, (p) => p.kolSol),
          name,
        ).toBeLessThanOrEqual(0.25);
        expect(
          interval(o, (p) => p.kolSag),
          name,
        ).toBeLessThanOrEqual(0.25);
        expect(
          interval(o, (p) => p.kivilcim),
          name,
        ).toBe(0);
      }
  });

  it("döngü yavaştır: gövde ve kol hiçbir hâlde saniyede bir turdan hızlı salınmaz", () => {
    // 0,05 sn adımla en hızlı değişim: genlik A, periyot T için en çok A·2π/T·dt. Kol 0,1 rad genlikle
    // en hızlı vurgu (NEFES × 0,375) sınırı belirler.
    const limit = 0.1 * ((Math.PI * 2) / (BREATH * 0.375 * 0.92)) * 0.05 * 1.05;
    for (const d of STATES) {
      let fastest = 0;
      for (let i = 0; i < 200; i++) {
        const a = pose(d, i * 0.05, 9 + i * 0.05, 2);
        const b = pose(d, (i + 1) * 0.05, 9 + (i + 1) * 0.05, 2);
        for (const k of ["ez", "yana", "don", "kolSol", "kolSag", "y"] as const)
          fastest = Math.max(fastest, Math.abs(a[k] - b[k]));
      }
      expect(fastest, d).toBeLessThanOrEqual(limit);
    }
  });

  it("çalışan hâller canlıdır (soluk alır), tümüyle donmaz", () => {
    for (const d of STATES)
      expect(
        interval(examples(d), (p) => p.ez),
        d,
      ).toBeGreaterThan(0.01);
  });

  it("tohum fazı ve tempoyu kaydırır: iki çalışan aynı anda aynı pozda değildir", () => {
    expect(
      poseDifference(pose("duzenliyor", 1, 9, 1), pose("duzenliyor", 1, 9, 4)),
    ).toBeGreaterThan(0);
    // Tempo farkı: aynı fazda başlasalar da zamanla ayrışırlar.
    const diff = (t: number) => pose("gorsel", t, 9, 1).ez - pose("gorsel", t, 9, 2).ez;
    expect(Math.abs(diff(0) - diff(40))).toBeGreaterThan(0.001);
  });

  it("büyük hareket yalnız girişte bir kez oynar ve durulur", () => {
    // Bitti: bir kez sıçrar; kıvılcım parlar ve söner.
    expect(pose("bitti", 0.3, 0.3).y).toBeGreaterThan(0.12);
    expect(pose("bitti", 1, 1).y).toBe(0);
    expect(pose("bitti", 0.5, 0.5).kivilcim).toBe(1);
    expect(pose("bitti", 2, 2).kivilcim).toBe(0);
    // Hata: sarsılır ve durur.
    expect(Math.abs(pose("hata", 0.06, 0.06).don)).toBeGreaterThan(0.1);
    expect(Math.abs(pose("hata", 3, 3).don)).toBeLessThan(0.01);
    // Onay: bir kez zıplar.
    expect(pose("onay", 0.25, 0.25).y).toBeGreaterThan(0.08);
    expect(pose("onay", 0.6, 0.6).y).toBe(0);
    // Mesaj: girişte el sallar, sonra kol neredeyse sabit.
    const arm = (t0: number) =>
      interval(
        Array.from({ length: 20 }, (_, i) => pose("mesaj", 3 + t0 + i * 0.05, t0 + i * 0.05)),
        (p) => p.kolSag,
      );
    expect(arm(0)).toBeGreaterThan(0.3);
    expect(arm(2)).toBeLessThan(0.15);
  });

  it("komut koşu duruşunda bekler: yandan görünür, öne eğik, ön ayak adımda", () => {
    const frames = Array.from({ length: 40 }, (_, i) => pose("komut", i * 0.1, 5 + i * 0.1));
    expect(frames.every((p) => p.don > 0.5 && p.one > 0.2 && p.foot[0] > 0.05)).toBe(true);
    expect(frames.every((p) => p.kolSag > 0.3 && p.kolSol < -0.2)).toBe(true);
    // Girişte öne hamle yapıp yerine oturur.
    expect(pose("komut", 0, 0).one).toBeGreaterThan(pose("komut", 2, 2).one + 0.05);
  });
});
