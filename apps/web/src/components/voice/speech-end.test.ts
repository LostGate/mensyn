import { describe, expect, it } from "vitest";
import {
  SEGMENT_END_MS,
  extraWait,
  SpeechEndWaiter,
  COMPLETE_EXTRA_MS,
  PARTIAL_EXTRA_MS,
  isHalf,
} from "./speech-end";

/** Elle ilerletilen zamanlayıcı. */
function fakeTime() {
  let now = 0;
  let order = 0;
  const tasks = new Map<number, { an: number; fn: () => void }>();
  return {
    z: {
      set: (fn: () => void, ms: number) => {
        tasks.set(++order, { an: now + ms, fn });
        return order;
      },
      clear: (id: number) => void tasks.delete(id),
    },
    advance(ms: number) {
      const target = now + ms;
      for (;;) {
        const next = [...tasks.entries()]
          .filter(([, i]) => i.an <= target)
          .sort((a, b) => a[1].an - b[1].an)[0];
        if (!next) break;
        tasks.delete(next[0]);
        now = next[1].an;
        next[1].fn();
      }
      now = target;
    },
  };
}

const voice = (n: number) => new Float32Array(n).fill(n);

function setup(text = "") {
  const time = fakeTime();
  const finished: Float32Array[][] = [];
  const m = { metin: text };
  const b = new SpeechEndWaiter(
    () => m.metin,
    (s) => finished.push(s),
    time.z,
  );
  return { b, zaman: time, biten: finished, m };
}

describe("isHalf", () => {
  it("tamamlanmış cümle yarım değil", () => {
    expect(isHalf("Bugün hava çok güzel.")).toBe(false);
    expect(isHalf("Ekip ne durumda?")).toBe(false);
    expect(isHalf("tamam teşekkürler")).toBe(false);
    expect(isHalf("")).toBe(false);
  });

  it("bağlaçla biten söz yarım", () => {
    expect(isHalf("Siteyi kontrol et ve")).toBe(true);
    expect(isHalf("bunu yapalım ama")).toBe(true);
    expect(isHalf("Çünkü")).toBe(true);
    expect(isHalf("bir de şunu ekle, yani")).toBe(true);
    expect(isHalf("Bana bir")).toBe(true);
  });

  it("duraksama sesiyle biten söz yarım", () => {
    expect(isHalf("Şimdi eee")).toBe(true);
    expect(isHalf("Şimdi eeeee")).toBe(true);
    expect(isHalf("onu ııı")).toBe(true);
    expect(isHalf("şey")).toBe(true);
    expect(isHalf("bakalım hmmm")).toBe(true);
  });

  it("virgül ya da üç noktayla biten söz yarım", () => {
    expect(isHalf("Önce raporu aç,")).toBe(true);
    expect(isHalf("Sonra...")).toBe(true);
  });

  it("büyük harf ve noktalama kararı bozmaz", () => {
    expect(isHalf("Raporu Aç VE")).toBe(true);
    expect(isHalf("raporu aç ve.")).toBe(false);
  });
});

describe("extraWait", () => {
  it("yarım sözde uzun, tamam sözde kısa bekler", () => {
    expect(extraWait("Raporu aç ve")).toBe(PARTIAL_EXTRA_MS);
    expect(extraWait("Raporu aç.")).toBe(COMPLETE_EXTRA_MS);
    expect(PARTIAL_EXTRA_MS).toBeGreaterThan(COMPLETE_EXTRA_MS);
    // Susunca toplam gecikme ~1 sn civarında kalır.
    expect(SEGMENT_END_MS + COMPLETE_EXTRA_MS).toBeLessThanOrEqual(1200);
  });
});

describe("SpeechEndWaiter", () => {
  it("tamam sözü kısa beklemeden sonra bitirir", () => {
    const { b, zaman: time, biten: finished } = setup("Raporu aç.");
    b.segmentDone(voice(1));
    expect(b.bekliyor).toBe(true);
    time.advance(COMPLETE_EXTRA_MS - 1);
    expect(finished).toHaveLength(0);
    time.advance(1);
    expect(finished).toEqual([[voice(1)]]);
    expect(b.bekliyor).toBe(false);
  });

  it("yarım sözde uzun bekler", () => {
    const { b, zaman: time, biten: finished } = setup("Raporu aç ve");
    b.segmentDone(voice(1));
    time.advance(PARTIAL_EXTRA_MS - 1);
    expect(finished).toHaveLength(0);
    time.advance(1);
    expect(finished).toHaveLength(1);
  });

  it("karar kısa beklemenin sonundaki yazıyla verilir (son kelime geç gelir)", () => {
    const { b, zaman: time, biten: finished, m } = setup("Raporu aç");
    b.segmentDone(voice(1));
    m.metin = "Raporu aç ve";
    time.advance(COMPLETE_EXTRA_MS);
    expect(finished).toHaveLength(0);
    time.advance(PARTIAL_EXTRA_MS - COMPLETE_EXTRA_MS);
    expect(finished).toHaveLength(1);
  });

  it("beklerken konuşma sürerse söz bölünmez, bölütler birlikte biter", () => {
    const { b, zaman: time, biten: finished } = setup("Raporu aç ve");
    b.segmentDone(voice(1));
    time.advance(1000);
    expect(b.basladi()).toBe(true);
    time.advance(5000);
    expect(finished).toHaveLength(0);
    b.segmentDone(voice(2));
    time.advance(PARTIAL_EXTRA_MS);
    expect(finished).toEqual([[voice(1), voice(2)]]);
  });

  it("beklemede değilken başlayan söz yenidir", () => {
    const { b, zaman: time } = setup("Tamam.");
    expect(b.basladi()).toBe(false);
    b.segmentDone(voice(1));
    time.advance(COMPLETE_EXTRA_MS);
    expect(b.basladi()).toBe(false);
  });

  it("devamdaki yanlış alarm sözü iptal etmez, önceki bölütle bitirir", () => {
    const { b, zaman: time, biten: finished } = setup("Tamam.");
    b.segmentDone(voice(1));
    expect(b.basladi()).toBe(true);
    expect(b.falseAlarm()).toBe(true);
    time.advance(COMPLETE_EXTRA_MS);
    expect(finished).toEqual([[voice(1)]]);
  });

  it("yeni sözdeki yanlış alarm bekleyiciye ait değil", () => {
    const { b } = setup();
    expect(b.falseAlarm()).toBe(false);
  });

  it("temizle bekleyen sözü bırakır", () => {
    const { b, zaman: time, biten: finished } = setup("Tamam.");
    b.segmentDone(voice(1));
    b.clear();
    time.advance(10_000);
    expect(finished).toHaveLength(0);
    expect(b.bekliyor).toBe(false);
  });
});
