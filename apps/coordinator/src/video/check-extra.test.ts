import { describe, expect, it } from "vitest";
import { voiceRiskMoments, x264Crf } from "./check";

describe("video kontrol: CRF ve ses tabanı", () => {
  it("x264 SEI metninden CRF okur, CRF değilse null", () => {
    const sei = (s: string) =>
      new Uint8Array(
        Buffer.from(
          `\0\0junk x264 - core 165 - H.264/MPEG-4 AVC codec - options: cabac=1 ref=3 rc=${s} mbtree=1 crf=10.0 qcomp=0.60\0`,
          "latin1",
        ),
      );
    expect(x264Crf(sei("crf"))).toBe(10);
    expect(x264Crf(sei("abr"))).toBeNull();
    expect(x264Crf(new Uint8Array(16))).toBeNull();
  });

  it("sessizlikten çıkış ve ilk 0,5 sn şişkin sıçrama vermez", () => {
    const M = [
      { t: 0.1, M: -120 },
      { t: 0.3, M: -120 },
      { t: 0.5, M: -14 },
      ...Array.from({ length: 20 }, (_, i) => ({ t: 0.6 + i * 0.1, M: -14 })),
      { t: 2.7, M: -90 },
      { t: 2.9, M: -90 },
      { t: 3.1, M: -15 },
    ];
    const moments = voiceRiskMoments(M, [], 30);
    expect(moments.every((a) => !/\+\d{3}/.test(a.neden))).toBe(true);
    expect(moments.find((a) => a.t === 3.1)?.neden).toBe("sudden loudness rise +35 LU");
  });
});
