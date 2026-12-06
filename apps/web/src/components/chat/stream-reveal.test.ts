import { describe, expect, it } from "vitest";
import {
  APPEARING_MS,
  SPREAD_MAX_MS,
  splitForReveal,
  drawingParts,
  processTrace,
  newTrace,
  type FlowCounter,
} from "./stream-reveal";

const counter = (pieces: FlowCounter["pieces"], now: number): FlowCounter => ({
  konum: 0,
  pieces,
  simdi: now,
});

describe("akış belirmesi", () => {
  it("genç parça yoksa metni tek düz parça bırakır ve konumu ilerletir", () => {
    const s = counter([], 1000);
    expect(splitForReveal("merhaba dünya", s)).toEqual([{ metin: "merhaba dünya", bas: 0 }]);
    expect(s.konum).toBe(13);
  });

  it("yalnız yeni parçadaki kelimeleri soldan sağa artan gecikmeyle böler", () => {
    const s = counter([{ bas: 8, zaman: 1000, spread: 200, length: 12 }], 1000);
    const p = splitForReveal("eski ok yeni gelen", s);
    expect(p[0]).toEqual({ metin: "eski ok ", bas: 0 });
    const young = p.slice(1);
    expect(young.map((x) => x.metin)).toEqual(["yeni ", "gelen"]);
    // ilk kelime hemen başlar, sonraki daha geç (pozitif gecikme = henüz başlamadı)
    expect(young[0]!.delay).toBe(0);
    expect(young[1]!.delay).toBeGreaterThan(0);
    expect(young[1]!.delay).toBeLessThanOrEqual(200);
  });

  it("çizim tekrarında başlamış animasyonun gecikmesi eksiye kayar, süre dolunca düz metne döner", () => {
    const part = { bas: 0, zaman: 1000, spread: 0, length: 4 };
    expect(splitForReveal("yeni", counter([part], 1100))[0]!.delay).toBe(-100);
    expect(splitForReveal("yeni", counter([part], 1000 + APPEARING_MS))).toEqual([
      { metin: "yeni", bas: 0 },
    ]);
  });

  it("geçmişten gelen mesaj (akmıyor) animasyonsuz basılır", () => {
    const trace = newTrace();
    const { pieces, yeni: newValue } = drawingParts(trace, 500, false, 1000);
    expect(pieces).toEqual([]);
    expect(newValue).toBeNull();
  });

  it("akarken her güncellemeyi önceki basılan uzunluktan başlayan yeni parça yapar", () => {
    const trace = newTrace();
    const first = drawingParts(trace, 5, true, 1000);
    expect(first.yeni).toMatchObject({ bas: 0, length: 5, spread: SPREAD_MAX_MS });
    processTrace(trace, 5, 5, first.yeni, 1000);
    const second = drawingParts(trace, 12, true, 1080);
    expect(second.yeni).toMatchObject({ bas: 5, length: 7, spread: 80 });
    expect(second.pieces.map((p) => p.bas)).toEqual([0, 5]);
    // metin değişmeden yeniden çizim yeni parça eklemez
    processTrace(trace, 12, 12, second.yeni, 1080);
    expect(drawingParts(trace, 12, true, 1100).yeni).toBeNull();
    // süre dolunca iz boşalır
    processTrace(trace, 12, 12, null, 1000 + SPREAD_MAX_MS + APPEARING_MS + 1);
    expect(trace.pieces).toEqual([]);
  });

  it("metin kısalırsa artık olmayan konumdaki parçaları atar", () => {
    const trace = newTrace();
    processTrace(trace, 20, 20, { bas: 15, zaman: 1000, spread: 0, length: 5 }, 1000);
    processTrace(trace, 10, 10, null, 1010);
    expect(trace.pieces).toEqual([]);
    expect(drawingParts(trace, 10, true, 1020).yeni).toBeNull();
  });
});
