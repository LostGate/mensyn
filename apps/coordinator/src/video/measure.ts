// `video kontrol` ölçüm adımı: ffprobe/ffmpeg çağırır, `check.ts`'teki saf hesaplarla madde listesi
// kurar. Analiz 320 px genişliğe küçültülmüş kopyada yapılır (hızlı; render değildir).
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import {
  parseSubtitle,
  frozenIntervals,
  ebur128Summary,
  faststartVar,
  transitionRepeats,
  sourcelessNumbers,
  type Entry,
  parseMetadata,
  readingProblems,
  ratioNumber,
  brightnessSpikes,
  sceneCuts,
  voiceRiskMoments,
  type KindProfile,
  x264Crf,
  zk,
} from "./check";

const FFMPEG = process.env.FFMPEG || "ffmpeg";
const FFPROBE = process.env.FFPROBE || "ffprobe";

function run(command: string, args: string[]): { kod: number; cikti: string; hata: string } {
  const r = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    windowsHide: true,
  });
  if (r.error) throw r.error;
  return { kod: r.status ?? 1, cikti: r.stdout ?? "", hata: r.stderr ?? "" };
}

export function ffmpegVar(): boolean {
  try {
    return run(FFMPEG, ["-version"]).kod === 0 && run(FFPROBE, ["-version"]).kod === 0;
  } catch {
    return false;
  }
}

interface ProbeFlow {
  codec_type: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  pix_fmt?: string;
  color_primaries?: string;
  color_transfer?: string;
  color_space?: string;
  sample_rate?: string;
  bit_rate?: string;
}

interface Probe {
  streams: ProbeFlow[];
  format: { duration?: string; bit_rate?: string };
}

export function probe(file: string): Probe {
  const r = run(FFPROBE, [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_streams",
    "-show_format",
    file,
  ]);
  if (r.kod !== 0) throw new Error(`ffprobe could not read: ${r.hata.trim().slice(0, 300)}`);
  return JSON.parse(r.cikti) as Probe;
}

const ANALYSIS = "fps=10,scale=320:-2,format=gray";

/** moov sondaysa (faststart yok) x264 SEI mdat başında kalır; yine de dosya sonunun 1 MB'ı da okunur. */
function lastPart(file: string): Uint8Array {
  const height = statSync(file).size;
  const n = Math.min(height, 1024 * 1024);
  const b = Buffer.alloc(n);
  const fd = openSync(file, "r");
  readSync(fd, b, 0, n, height - n);
  closeSync(fd);
  return b;
}

export interface CheckInput {
  dosya: string;
  profil: KindProfile;
  outputDir: string;
  altyazi?: string | undefined;
  plan?: string | undefined;
  kaynak?: string | undefined;
}

export function videoCheck(g: CheckInput): Entry[] {
  const p = probe(g.dosya);
  const v = p.streams.find((s) => s.codec_type === "video");
  const a = p.streams.find((s) => s.codec_type === "audio");
  const duration = Number(p.format.duration ?? 0);
  const m: Entry[] = [];
  if (!v) throw new Error("the video has no picture stream");
  const pr = g.profil;

  // --- md. 11 / video.md: biçim ---
  const fps = ratioNumber(v.avg_frame_rate) ?? ratioNumber(v.r_frame_rate) ?? 0;
  const sizeOk = v.width === pr.width && v.height === pr.height;
  m.push({
    no: "11",
    ad: "Resolution",
    sonuc: sizeOk ? "geçti" : "kaldı",
    deger: `${v.width}×${v.height} (target ${pr.width}×${pr.height})`,
    yer: "ffprobe",
  });
  const fpsOk = pr.fps === null ? fps >= 23.9 : Math.abs(fps - pr.fps) < 0.05;
  m.push({
    no: "11",
    ad: "Frame rate",
    sonuc: fpsOk ? "geçti" : "kaldı",
    deger: `${fps.toFixed(2)} fps (target ${pr.fps ?? "≥ 24"})`,
    yer: "ffprobe avg_frame_rate",
  });
  const bas = Buffer.alloc(1024 * 1024);
  const fd = openSync(g.dosya, "r");
  const read = readSync(fd, bas, 0, bas.length, 0);
  closeSync(fd);
  const basData = bas.subarray(0, read);
  const bitRate = Number(v.bit_rate ?? p.format.bit_rate ?? 0);
  // Kaliteye göre kodlanmış (x264 CRF ≤ 18) videoda düşük bit hızı içeriğin sadeliğindendir, açlık değil.
  const crf = x264Crf(basData) ?? x264Crf(lastPart(g.dosya));
  const bitOk = bitRate >= pr.minBitRate || (crf !== null && crf <= 18);
  m.push({
    no: "11",
    ad: "Bit rate (or CRF ≤ 18)",
    sonuc: bitOk ? "geçti" : "kaldı",
    deger: `${(bitRate / 1e6).toFixed(1)} Mbps (minimum ${(pr.minBitRate / 1e6).toFixed(0)})${crf !== null ? ` · x264 CRF ${crf}` : ""}`,
    yer: `${v.bit_rate ? "ffprobe stream bit_rate" : "ffprobe format bit_rate (including audio)"}${crf !== null ? " + x264 SEI" : ""}`,
  });
  const colorOk =
    v.pix_fmt === "yuv420p" &&
    v.color_primaries === "bt709" &&
    v.color_transfer === "bt709" &&
    v.color_space === "bt709";
  m.push({
    no: "video.md",
    ad: "Color: yuv420p + BT.709 tags",
    sonuc: colorOk ? "geçti" : "kaldı",
    deger: `${v.pix_fmt ?? "?"} · prim ${v.color_primaries ?? "none"} · trc ${v.color_transfer ?? "none"} · mat ${v.color_space ?? "none"}`,
    yer: "ffprobe",
  });
  const fs = faststartVar(basData);
  m.push({
    no: "video.md",
    ad: "faststart (moov first)",
    sonuc: fs === null ? "ölçülemedi" : fs ? "geçti" : "kaldı",
    deger:
      fs === null
        ? "top-level boxes could not be read"
        : fs
          ? "moov before mdat"
          : "moov at the end",
    yer: "MP4 box order",
  });

  // --- ses ---
  let momentary: ReturnType<typeof parseMetadata> = [];
  if (a) {
    const r = run(FFMPEG, [
      "-hide_banner",
      "-nostats",
      "-i",
      g.dosya,
      "-vn",
      "-af",
      "ebur128=peak=true:metadata=1,ametadata=print:key=lavfi.r128.M",
      "-f",
      "null",
      "-",
    ]);
    const oz = ebur128Summary(r.hata);
    momentary = parseMetadata(r.hata);
    const lufsOk = oz.lufs !== null && Math.abs(oz.lufs - pr.lufs) <= 1;
    m.push({
      no: "video.md",
      ad: `Loudness ${pr.lufs} LUFS (±1)`,
      sonuc: oz.lufs === null ? "ölçülemedi" : lufsOk ? "geçti" : "kaldı",
      deger: oz.lufs === null ? "no ebur128 summary" : `${oz.lufs} LUFS`,
      yer: "ffmpeg ebur128",
    });
    m.push({
      no: "video.md",
      ad: `True peak ≤ ${pr.peakDbtp} dBTP`,
      sonuc: oz.peak === null ? "ölçülemedi" : oz.peak <= pr.peakDbtp ? "geçti" : "kaldı",
      deger: oz.peak === null ? "no ebur128 summary" : `${oz.peak} dBTP`,
      yer: "ffmpeg ebur128 peak=true",
    });
    m.push({
      no: "video.md",
      ad: "Audio sample rate 48 kHz",
      sonuc: a.sample_rate === "48000" ? "geçti" : "kaldı",
      deger: `${a.sample_rate ?? "?"} Hz`,
      yer: "ffprobe",
    });
  } else {
    m.push({
      no: "video.md",
      ad: "Audio",
      sonuc: "kaldı",
      deger: "no audio stream",
      yer: "ffprobe",
    });
  }

  // --- görüntü analizleri ---
  const bright = parseMetadata(
    run(FFMPEG, [
      "-hide_banner",
      "-nostats",
      "-i",
      g.dosya,
      "-an",
      "-vf",
      `${ANALYSIS},signalstats,metadata=print`,
      "-f",
      "null",
      "-",
    ]).hata,
  );
  const difference = parseMetadata(
    run(FFMPEG, [
      "-hide_banner",
      "-nostats",
      "-i",
      g.dosya,
      "-an",
      "-vf",
      `${ANALYSIS},tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG`,
      "-f",
      "null",
      "-",
    ]).hata,
  );
  const cuts = sceneCuts(
    run(FFMPEG, [
      "-hide_banner",
      "-nostats",
      "-i",
      g.dosya,
      "-an",
      "-vf",
      "scale=320:-2,scdet=threshold=10",
      "-f",
      "null",
      "-",
    ]).hata,
  );

  // md. 6: ilk kare ve ilk 2 sn
  const first = bright[0];
  const interval = first ? (first.YMAX ?? 0) - (first.YMIN ?? 0) : 0;
  const firstPlain = !first || interval < 24;
  const firstTwo = difference.filter((k) => k.t <= 2);
  const firstTwoFrozen =
    firstTwo.length > 0 &&
    firstTwo.filter((k) => (k.YAVG ?? 99) < 0.35).length / firstTwo.length > 0.9;
  m.push({
    no: "6",
    ad: "First frame is not flat/black, there is motion in the first 2 s",
    sonuc: firstPlain || firstTwoFrozen ? "kaldı" : "geçti",
    deger: `first-frame brightness range ${interval.toFixed(0)}/255${first ? `, avg. ${first.YAVG?.toFixed(0)}` : ""}; first 2 s frozen ratio ${firstTwo.length ? Math.round((firstTwo.filter((k) => (k.YAVG ?? 99) < 0.35).length / firstTwo.length) * 100) : 0}%`,
    yer: "signalstats YMIN/YMAX 00:00.0",
  });

  // md. 7: donuk bölüm
  const frozen = frozenIntervals(difference).filter((x) => x.bit - x.bas > pr.staticSeconds);
  m.push({
    no: "7",
    ad: `Frozen section ≤ ${pr.staticSeconds} s`,
    sonuc: frozen.length ? "kaldı" : "geçti",
    deger: frozen.length
      ? frozen.map((x) => `${zk(x.bas)}–${zk(x.bit)} (${(x.bit - x.bas).toFixed(1)} s)`).join(", ")
      : `longest ${Math.max(0, ...frozenIntervals(difference).map((x) => x.bit - x.bas)).toFixed(1)} s`,
    yer: "tblend difference YAVG<0.35 @10 fps (motion-video-kit frozen-time)",
  });

  // md. 9: parlaklık sıçraması
  const spike = brightnessSpikes(bright);
  m.push({
    no: "9",
    ad: "No sudden brightness jump at transitions (Δ ≤ 50/255)",
    sonuc: spike.length ? "kaldı" : "geçti",
    deger: spike.length
      ? spike.map((s) => `${zk(s.t)} Δ${s.difference}`).join(", ")
      : `largest Δ ${Math.max(0, ...bright.slice(1).map((k, i) => Math.abs((k.YAVG ?? 0) - (bright[i]!.YAVG ?? 0)))).toFixed(1)}`,
    yer: "signalstats YAVG @10 fps",
  });

  // md. 8: dinlenecek anlar (ajan sesi duyamaz)
  if (a) {
    const moments = voiceRiskMoments(momentary, cuts, fps || 30);
    m.push({
      no: "8",
      ad: "Cut/major motion within ±2 frames of the sound",
      sonuc: "ölçülemedi",
      deger: moments.length
        ? `listen: ${moments.map((x) => `${zk(x.t)} ${x.neden}`).join("; ")}`
        : `no risky moment (${cuts.length} cuts)`,
      yer: "scdet cuts + ebur128 momentary; verify by ear",
    });
  }

  // md. 5: güvenli alan şablonu (göz kontrolü)
  mkdirSync(g.outputDir, { recursive: true });
  const png = join(g.outputDir, "guvenli-alan.png");
  if (pr.vertical) {
    // En geniş değerler (çıta md. 5): üst 270, alt 670, sağ 140 px @1080×1920; videonun boyutuna ölçeklenir.
    const W = v.width ?? 1080;
    const H = v.height ?? 1920;
    const upper = Math.round((270 / 1920) * H);
    const alt = Math.round((670 / 1920) * H);
    const right = Math.round((140 / 1080) * W);
    const box = `drawbox=x=0:y=0:w=iw:h=${upper}:color=red@0.35:t=fill,drawbox=x=0:y=ih-${alt}:w=iw:h=${alt}:color=red@0.35:t=fill,drawbox=x=iw-${right}:y=0:w=${right}:h=ih:color=red@0.35:t=fill`;
    const times = [0.25, 0.5, 0.75].map((o) => (duration * o).toFixed(2));
    const args = ["-hide_banner", "-loglevel", "error", "-y"];
    for (const z of times) args.push("-ss", z, "-i", g.dosya);
    args.push(
      "-filter_complex",
      `${times.map((_, i) => `[${i}:v]${box},scale=-2:960[k${i}]`).join(";")};${times.map((_, i) => `[k${i}]`).join("")}hstack=inputs=3`,
      "-frames:v",
      "1",
      png,
    );
    const r = run(FFMPEG, args);
    m.push({
      no: "5",
      ad: "No important content in the platform UI area",
      sonuc: "ölçülemedi",
      deger:
        r.kod === 0
          ? "visual check: no text/faces in the red areas"
          : `template could not be produced: ${r.hata.trim().slice(0, 120)}`,
      yer: r.kod === 0 ? png : "ffmpeg drawbox",
    });
  } else {
    m.push({
      no: "5",
      ad: "Vertical safe area",
      sonuc: "uygulanmaz",
      deger: "horizontal video",
      yer: "-",
    });
  }

  // md. 4 ve doğruluk: altyazı
  if (g.altyazi && existsSync(g.altyazi)) {
    const lines = parseSubtitle(readFileSync(g.altyazi, "utf8"));
    const problem = readingProblems(lines);
    m.push({
      no: "4",
      ad: "Reading speed ≤ 17 chars/s, line ≤ 42, ≤ 2 lines",
      sonuc: problem.length ? "kaldı" : "geçti",
      deger: problem.length
        ? problem
            .slice(0, 5)
            .map((s) => `${zk(s.bas)} ${s.neden}`)
            .join(", ") + (problem.length > 5 ? ` (+${problem.length - 5})` : "")
        : `${lines.length} lines clean`,
      yer: g.altyazi,
    });
    if (g.kaynak && existsSync(g.kaynak)) {
      const none = sourcelessNumbers(
        lines.map((s) => s.metin).join(" "),
        readFileSync(g.kaynak, "utf8"),
      );
      m.push({
        no: "video.md",
        ad: "On-screen numbers are in the source list",
        sonuc: none.length ? "kaldı" : "geçti",
        deger: none.length ? `not in the source: ${none.join(", ")}` : "all in the source",
        yer: g.kaynak,
      });
    } else {
      m.push({
        no: "video.md",
        ad: "On-screen numbers are in the source",
        sonuc: "ölçülemedi",
        deger: "no source file given (--kaynak)",
        yer: "-",
      });
    }
  } else {
    m.push({
      no: "4",
      ad: "Reading speed",
      sonuc: "ölçülemedi",
      deger: "no subtitle file given (--altyazi SRT/JSON)",
      yer: "-",
    });
  }

  // md. 2: geçiş tekrarı
  if (g.plan && existsSync(g.plan)) {
    const repeat = transitionRepeats(JSON.parse(readFileSync(g.plan, "utf8")));
    m.push({
      no: "2",
      ad: "The same transition is not repeated back to back",
      sonuc: repeat.length ? "kaldı" : "geçti",
      deger: repeat.length
        ? repeat.map((t) => `scene ${t.sira}: ${t.gecis}`).join(", ")
        : "no repeat",
      yer: g.plan,
    });
  } else {
    m.push({
      no: "2",
      ad: "Transition repeat",
      sonuc: "ölçülemedi",
      deger: "no plan given (--plan JSON)",
      yer: "-",
    });
  }

  for (const [no, name] of [
    ["1", "Every motion has a purpose"],
    ["3", "No stutter/jumping objects"],
    ["10", "Text is sharp and aligned when its motion ends"],
  ] as const)
    m.push({
      no,
      ad: name,
      sonuc: "ölçülemedi",
      deger: "visual check: contact sheet + critic round",
      yer: "inceleme/elestirmen.md",
    });

  return m;
}
