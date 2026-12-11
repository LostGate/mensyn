import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseIndex } from "../reference-find";
import {
  parseSubtitle,
  barTable,
  frozenIntervals,
  ebur128Summary,
  faststartVar,
  transitionRepeats,
  sourcelessNumbers,
  parseMetadata,
  readingProblems,
  ratioNumber,
  brightnessSpikes,
  sceneCuts,
  voiceRiskMoments,
  KINDS,
} from "./check";
import { selectionText, videoSec } from "./library";
import { ffmpegVar, videoCheck } from "./measure";

const INDEX = `# Video kütüphanesi
## Tarifler
- tarif · video-projesi · Video Projesi anlatım videosu: senaryo, ElevenLabs, Remotion · #video-projesi #anlatim #tiktok · 2026-11-16
- tarif · ornek-proje-reel · Örnek Proje ürün reel'i: Blender çekim + yazı katmanı · #ornek-proje #reel #urun · 2026-11-16
## Motorlar
- motor · remotion · React ile kodla video, Video Projesi hattı · #video-projesi #remotion · 2026-11-16
- motor · blender · Ürün çekimi, kamera ve ışık · #ornek-proje #3b · 2026-11-16
## Stiller
- stil · chalkboard · Tebeşir tahtası anlatımı · #video-projesi #anlatim #2b · 2026-11-16
- stil · isometric-diagram · İzometrik mekanizma şeması · #video-projesi #mekanizma · 2026-11-16
- stil · blueprint · Teknik çizim görünümü · #video-projesi #mekanizma #teknik · 2026-11-16
- stil · product-hero · Siyah fonda ürün kahraman çekimi · #ornek-proje #urun · 2026-11-16
## Bileşenler
- bilesen · sayac · Sayı sayan rozet · #video-projesi #remotion #sayi · 2026-11-16
## Kontroller
- kontrol · donuk-kare · Durağan bölümü ölçer · #zorunlu #tempo · 2026-11-16
- inceleme · elestirmen · Temiz bağlamlı tek tur inceleme · #zorunlu #kalite · 2026-11-16
## Araçlar
- arac · rea-video · Referans videoyu çekim çekim ölçer · #referans #analiz · 2026-11-16
`;

describe("video sec", () => {
  const lines = parseIndex(INDEX);

  it("Video Projesi işinde tarif, motor, stil ve zorunlu kontrolleri seçer", () => {
    const s = videoSec(lines, "video studio buzdolabı mekanizma anlatımı");
    expect(s.tarif?.konu).toBe("video-projesi");
    expect(s.tur).toBe("video-projesi");
    expect(s.motorlar[0]?.konu).toBe("remotion");
    expect(s.stiller.map((x) => x.konu)).toContain("isometric-diagram");
    expect(s.stiller.map((x) => x.konu)).not.toContain("product-hero");
    expect(s.zorunlu.map((x) => x.konu)).toEqual(["donuk-kare", "elestirmen"]);
  });

  it("Örnek Proje reel'inde Örnek Proje tarifini ve motorunu bulur", () => {
    const s = videoSec(lines, "robot kol ürün reel");
    expect(s.tarif?.konu).toBe("ornek-proje-reel");
    expect(s.motorlar[0]?.konu).toBe("blender");
    expect(s.stiller[0]?.konu).toBe("product-hero");
  });

  it("--haric ile son kullanılan stili düşer", () => {
    const s = videoSec(lines, "video studio mekanizma", { excluded: ["isometric-diagram"] });
    expect(s.stiller.map((x) => x.konu)).not.toContain("isometric-diagram");
  });

  it("uygun tarif yoksa genel tür ve okunur metin verir", () => {
    const s = videoSec(lines, "düğün klibi");
    expect(s.tarif).toBeNull();
    expect(s.tur).toBe("genel");
    expect(selectionText(s, "K")).toContain("no suitable recipe");
    expect(selectionText(s, "K")).toContain("video kontrol <mp4> --tur genel");
  });
});

describe("video kontrol: ayrıştırma ve hesap", () => {
  it("metadata=print çıktısını kare kare okur", () => {
    const m = parseMetadata(
      "[Parsed_metadata_4 @ 0] frame:0    pts:0       pts_time:0\n[Parsed_metadata_4 @ 0] lavfi.signalstats.YAVG=16.5\n[Parsed_metadata_4 @ 0] lavfi.signalstats.YMIN=16\n[Parsed_metadata_4 @ 0] frame:1 pts:1 pts_time:0.1\n[x] lavfi.signalstats.YAVG=200\n[x] lavfi.r128.M=-inf",
    );
    expect(m).toEqual([
      { t: 0, YAVG: 16.5, YMIN: 16 },
      { t: 0.1, YAVG: 200, M: -Infinity },
    ]);
  });

  it("ebur128 özetinden LUFS ve tepe", () => {
    const o = ebur128Summary(
      "[Parsed_ebur128_0 @ 0] Summary:\n\n  Integrated loudness:\n    I:         -14.2 LUFS\n    Threshold: -24.5 LUFS\n\n  True peak:\n    Peak:       -1.4 dBFS",
    );
    expect(o).toEqual({ lufs: -14.2, peak: -1.4 });
    expect(ebur128Summary("yok")).toEqual({ lufs: null, peak: null });
  });

  it("scdet kesmeleri ve oran", () => {
    expect(
      sceneCuts("[scdet] lavfi.scd.score: 40.1, lavfi.scd.time: 1.5\n lavfi.scd.time: 3.033"),
    ).toEqual([1.5, 3.033]);
    expect(ratioNumber("30000/1001")).toBeCloseTo(29.97, 2);
    expect(ratioNumber("0/0")).toBeNull();
  });

  it("donuk aralıklar: art arda donuk örnekler tek aralık", () => {
    const frame = (t: number, y: number) => ({ t, YAVG: y });
    const k = [
      frame(0.1, 5),
      frame(0.2, 0.1),
      frame(0.3, 0.1),
      frame(0.4, 0.2),
      frame(0.5, 4),
      frame(0.6, 0.1),
    ];
    expect(frozenIntervals(k)).toEqual([
      { bas: 0.1, bit: 0.4 },
      { bas: 0.5, bit: 0.6 },
    ]);
  });

  it("parlaklık sıçraması eşikten büyük farkı bulur", () => {
    expect(
      brightnessSpikes([
        { t: 0, YAVG: 20 },
        { t: 0.1, YAVG: 30 },
        { t: 0.2, YAVG: 200 },
      ]),
    ).toEqual([{ t: 0.2, difference: 170 }]);
  });

  it("faststart: moov mdat'tan önce mi", () => {
    const box = (tur: string, height = 8) => {
      const b = new Uint8Array(height);
      new DataView(b.buffer).setUint32(0, height);
      b.set(
        [...tur].map((c) => c.charCodeAt(0)),
        4,
      );
      return b;
    };
    const merge = (...p: Uint8Array[]) => {
      const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
      let o = 0;
      for (const x of p) {
        out.set(x, o);
        o += x.length;
      }
      return out;
    };
    expect(faststartVar(merge(box("ftyp", 16), box("moov"), box("mdat")))).toBe(true);
    expect(faststartVar(merge(box("ftyp", 16), box("mdat"), box("moov")))).toBe(false);
    expect(faststartVar(new Uint8Array(4))).toBeNull();
  });

  it("altyazı: SRT ve JSON, okuma hızı sınırları", () => {
    const srt =
      "1\n00:00:00,000 --> 00:00:01,000\nKısa\n\n2\n00:00:01,000 --> 00:00:02,000\nBu cümle bir saniyede okunamayacak kadar uzun yazılmış\n";
    const s = parseSubtitle(srt);
    expect(s).toHaveLength(2);
    expect(s[1]!.bas).toBe(1);
    const problem = readingProblems(s);
    expect(problem.map((x) => x.bas)).toEqual([1, 1]);
    expect(problem[0]!.neden).toMatch(/chars\/s/);
    expect(problem[1]!.neden).toMatch(/line of \d+ characters/);
    expect(parseSubtitle('[{"start":0,"end":2,"text":"Merhaba"}]')).toEqual([
      { bas: 0, bit: 2, metin: "Merhaba" },
    ]);
  });

  it("geçiş tekrarı ve kaynaksız sayılar", () => {
    expect(
      transitionRepeats({ sahneler: [{ gecis: "kayma" }, { gecis: "kayma" }, { gecis: "zoom" }] }),
    ).toEqual([{ sira: 2, gecis: "kayma" }]);
    expect(transitionRepeats([{ gecis: "a" }, { gecis: "b" }])).toEqual([]);
    expect(
      sourcelessNumbers("Kompresör 1.200 W, 3,5 bar ve 42 derece", "güç: 1200 W; basınç 3.5 bar"),
    ).toEqual(["42"]);
  });

  it("ses riski: ses olayı olmayan kesme dinlenecek anlara girer", () => {
    const M = Array.from({ length: 50 }, (_, i) => ({ t: i * 0.1, M: i === 30 ? -10 : -30 }));
    const moments = voiceRiskMoments(M, [1.0, 3.0], 30);
    expect(moments.some((a) => a.t === 1 && a.neden.includes("no sound event"))).toBe(true);
    expect(moments.some((a) => a.t === 3 && a.neden.includes("no sound event"))).toBe(false);
  });

  it("çıta tablosu özeti ölçülemeyenleri ayrı sayar", () => {
    const t = barTable("x", [
      { no: "7", ad: "a", sonuc: "geçti", deger: "1", yer: "y" },
      { no: "6", ad: "b", sonuc: "kaldı", deger: "2|3", yer: "y" },
      { no: "1", ad: "c", sonuc: "ölçülemedi", deger: "göz", yer: "y" },
      { no: "5", ad: "d", sonuc: "uygulanmaz", deger: "-", yer: "-" },
    ]);
    expect(t).toContain("Summary: 1/2 passed · 1 failed · 1 unmeasured · 1 not applicable");
    expect(t).toContain("2\\|3");
  });
});

// Gerçek ffmpeg ile küçük deneme videoları (ffmpeg yoksa atlanır).
describe.skipIf(!ffmpegVar())("video kontrol: gerçek dosya", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "video-kontrol-"));
    const ff = (args: string[]) => {
      const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
        encoding: "utf8",
        windowsHide: true,
      });
      if (r.status !== 0) throw new Error(r.stderr);
    };
    // 4 sn siyah, sessiz, donuk; moov sonda.
    ff([
      "-f",
      "lavfi",
      "-i",
      "color=c=black:s=216x384:r=30:d=4",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=44100:cl=mono",
      "-t",
      "4",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      join(dir, "donuk.mp4"),
    ]);
    // 4 sn hareketli test deseni + ton, BT.709 etiketli, faststart.
    ff([
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=216x384:r=30:d=4",
      "-f",
      "lavfi",
      "-i",
      "sine=f=440:r=48000:d=4",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-b:v",
      "12M",
      "-vf",
      "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709",
      "-c:a",
      "aac",
      "-af",
      "volume=-6dB",
      "-movflags",
      "+faststart",
      join(dir, "hareketli.mp4"),
    ]);
    writeFileSync(
      join(dir, "alt.srt"),
      "1\n00:00:00,000 --> 00:00:00,500\nÇok uzun bir altyazı satırı burada duruyor\n",
    );
    writeFileSync(join(dir, "plan.json"), JSON.stringify([{ gecis: "kayma" }, { gecis: "kayma" }]));
  }, 60_000);
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const entry = (m: ReturnType<typeof videoCheck>, no: string) => m.filter((x) => x.no === no);

  it("donuk ve siyah videoyu yakalar", () => {
    const m = videoCheck({
      dosya: join(dir, "donuk.mp4"),
      profil: KINDS.genel!,
      outputDir: join(dir, "c1"),
    });
    expect(entry(m, "6")[0]!.sonuc).toBe("kaldı");
    expect(entry(m, "7")[0]!.sonuc).toBe("kaldı");
    expect(m.find((x) => x.ad === "faststart (moov first)")!.sonuc).toBe("kaldı");
    expect(m.find((x) => x.ad === "Audio sample rate 48 kHz")!.sonuc).toBe("kaldı");
    expect(existsSync(join(dir, "c1", "guvenli-alan.png"))).toBe(true);
  }, 60_000);

  it("hareketli videoda donuk/ilk kare geçer; altyazı ve plan sorunlarını bulur", () => {
    const m = videoCheck({
      dosya: join(dir, "hareketli.mp4"),
      profil: KINDS.genel!,
      outputDir: join(dir, "c2"),
      altyazi: join(dir, "alt.srt"),
      plan: join(dir, "plan.json"),
    });
    expect(entry(m, "6")[0]!.sonuc).toBe("geçti");
    expect(entry(m, "7")[0]!.sonuc).toBe("geçti");
    expect(entry(m, "11")[0]!.sonuc).toBe("kaldı"); // 216×384 ≠ 1080×1920
    expect(m.find((x) => x.ad.startsWith("Color"))!.sonuc).toBe("geçti");
    expect(m.find((x) => x.ad === "faststart (moov first)")!.sonuc).toBe("geçti");
    expect(entry(m, "4")[0]!.sonuc).toBe("kaldı");
    expect(entry(m, "2")[0]!.sonuc).toBe("kaldı");
    expect(m.find((x) => x.ad.startsWith("Loudness"))!.deger).toMatch(/LUFS/);
  }, 60_000);
});
