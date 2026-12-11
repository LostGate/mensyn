// Video kalite kapısı (2026-11-16): bir MP4'ü `veri\referanslar\cita\video-animasyon.md` maddelerine ve
// `playbooks\video.md` çıkış kurallarına göre ölçer. Burada yalnız saf hesap ve ayrıştırma var;
// ffmpeg/ffprobe çağrısı `measure.ts`'te.
// Uyarlanan kaynaklar:
//  - Donuk kare: motion-video-kit `scripts/frozen-time.sh` (MIT, echris6) — 10 fps, gri, ardışık kare
//    farkı (tblend difference) YAVG < 0,35 ise "donuk örnek".
//  - Teslim ve ses ölçümü: ffmpeg-skill `scripts/check.py`, `loudness.py` (MIT, kajisho5) mantığı:
//    ffprobe akış bilgisi + ebur128 (I, true peak).
//  - Fikirler (kod alınmadı): ilk kare kontrolü (brag), geçiş tekrarı (saas-motion-kit), ekrandaki
//    sayıyı kaynakla doğrulama (open-edit), dinlenecek riskli anlar (Barty-Bart/motion-graphics).

export type Result = "geçti" | "kaldı" | "ölçülemedi" | "uygulanmaz";

export interface Entry {
  /** Çıta madde numarası ya da "video.md". */
  no: string;
  ad: string;
  sonuc: Result;
  deger: string;
  /** Zaman kodu, dosya ya da ölçüm yöntemi. */
  yer: string;
}

export interface KindProfile {
  width: number;
  height: number;
  /** null: fps sabit değil, yalnız ≥ 24 aranır. */
  fps: number | null;
  /** Bundan uzun donuk bölüm "kaldı" (çıta tempo tablosu). */
  staticSeconds: number;
  lufs: number;
  peakDbtp: number;
  minBitRate: number;
  vertical: boolean;
}

// Video Studio fps: teslim edilen Inside Look videosu 60 fps (ffprobe, 2026-11-16) ve video.md 60 fps diyor;
// teknik.md:3 deki 30 fps eski. Durağan süreler çıta tempo tablosundan.
export const KINDS: Record<string, KindProfile> = {
  "video-projesi": {
    width: 1080,
    height: 1920,
    fps: 60,
    staticSeconds: 1.5,
    lufs: -14,
    peakDbtp: -1,
    minBitRate: 10e6,
    vertical: true,
  },
  "ornek-proje-reel": {
    width: 1080,
    height: 1920,
    fps: 30,
    staticSeconds: 3,
    lufs: -14,
    peakDbtp: -1,
    minBitRate: 10e6,
    vertical: true,
  },
  "ornek-proje-film": {
    width: 1920,
    height: 1080,
    fps: 30,
    staticSeconds: 3,
    lufs: -14,
    peakDbtp: -1,
    minBitRate: 12e6,
    vertical: false,
  },
  "uygulama-tanitim": {
    width: 1920,
    height: 1080,
    fps: null,
    staticSeconds: 3,
    lufs: -14,
    peakDbtp: -1,
    minBitRate: 8e6,
    vertical: false,
  },
  genel: {
    width: 1080,
    height: 1920,
    fps: null,
    staticSeconds: 3,
    lufs: -14,
    peakDbtp: -1,
    minBitRate: 8e6,
    vertical: true,
  },
};

// ---------- ffmpeg çıktısı ayrıştırma ----------

export interface MetaFrame {
  t: number;
  [key: string]: number;
}

/** `metadata=print` / `ametadata=print` çıktısı: her `pts_time:` satırı yeni kare, ardından `anahtar=değer`. */
export function parseMetadata(text: string): MetaFrame[] {
  const frames: MetaFrame[] = [];
  let current: MetaFrame | null = null;
  for (const line of text.split(/\r?\n/)) {
    const time = line.match(/pts_time:(-?[\d.]+)/);
    if (time) {
      current = { t: Number(time[1]) };
      frames.push(current);
      continue;
    }
    const kv = line.match(/(lavfi\.[\w.]+)=(-?[\d.]+|-?inf|nan)/i);
    if (kv && current) {
      const name = kv[1]!.split(".").pop()!;
      const d = Number(kv[2]);
      current[name] = Number.isFinite(d) ? d : kv[2]!.startsWith("-") ? -Infinity : Number.NaN;
    }
  }
  return frames;
}

export interface Ebur128Summary {
  lufs: number | null;
  peak: number | null;
}

export function ebur128Summary(text: string): Ebur128Summary {
  const summary = text.slice(text.lastIndexOf("Summary:"));
  const i = summary.match(/I:\s+(-?[\d.]+)\s+LUFS/);
  const p = summary.match(/Peak:\s+(-?[\d.]+|-inf)\s+dBFS/);
  return {
    lufs: i ? Number(i[1]) : null,
    peak: p ? (p[1] === "-inf" ? -Infinity : Number(p[1])) : null,
  };
}

export function sceneCuts(text: string): number[] {
  return [...text.matchAll(/lavfi\.scd\.time:\s*([\d.]+)/g)].map((m) => Number(m[1]));
}

/** "30000/1001" → 29.97 */
export function ratioNumber(s: string | undefined): number | null {
  if (!s) return null;
  const [a, b] = s.split("/").map(Number);
  if (!a || !Number.isFinite(a)) return null;
  return b ? a / b : a;
}

const SILENCE = -50;

/** x264'ün akışa yazdığı ayar metninden (SEI) CRF değeri; CRF kodlaması değilse null. */
export function x264Crf(data: Uint8Array): number | null {
  const text = Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("latin1");
  const i = text.indexOf("x264 - core");
  if (i < 0) return null;
  const setting = text.slice(i, i + 4000);
  if (!/rc=crf/.test(setting)) return null;
  const m = setting.match(/crf=([\d.]+)/);
  return m ? Number(m[1]) : null;
}

/** MP4 üst kutuları: `moov` `mdat`'tan önceyse faststart var. */
export function faststartVar(bas: Uint8Array): boolean | null {
  const dv = new DataView(bas.buffer, bas.byteOffset, bas.byteLength);
  let ofs = 0;
  while (ofs + 8 <= bas.length) {
    let height = dv.getUint32(ofs);
    const tur = String.fromCharCode(...bas.subarray(ofs + 4, ofs + 8));
    if (tur === "moov") return true;
    if (tur === "mdat") return false;
    if (height === 1) {
      if (ofs + 16 > bas.length) return null;
      height = Number(dv.getBigUint64(ofs + 8));
    }
    if (height < 8) return null;
    ofs += height;
  }
  return null;
}

// ---------- hesap ----------

export interface Interval {
  bas: number;
  bit: number;
}

/** Ardışık "donuk" örnekleri aralığa çevirir; `adim` örnek aralığı (sn). */
export function frozenIntervals(frames: MetaFrame[], threshold = 0.35, step = 0.1): Interval[] {
  const result: Interval[] = [];
  let bas: number | null = null;
  let son = 0;
  for (const k of frames) {
    const frozen = (k.YAVG ?? Number.POSITIVE_INFINITY) < threshold;
    if (frozen && bas === null) bas = k.t - step;
    if (!frozen && bas !== null) {
      result.push({ bas: Math.max(0, bas), bit: son });
      bas = null;
    }
    son = k.t;
  }
  if (bas !== null) result.push({ bas: Math.max(0, bas), bit: son });
  return result.map((a) => ({ bas: round(a.bas), bit: round(a.bit) }));
}

function round(n: number, b = 2): number {
  const k = 10 ** b;
  return Math.round(n * k) / k;
}

export function zk(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}

/** Ortalama parlaklıkta (0–255) bir örnekten ötekine `esik`ten büyük sıçrama. */
export function brightnessSpikes(
  frames: MetaFrame[],
  threshold = 50,
): { t: number; difference: number }[] {
  const result: { t: number; difference: number }[] = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!.YAVG;
    const b = frames[i]!.YAVG;
    if (a === undefined || b === undefined) continue;
    const difference = Math.abs(b - a);
    if (difference > threshold) result.push({ t: frames[i]!.t, difference: round(difference, 1) });
  }
  return result;
}

export interface SubtitleLine {
  bas: number;
  bit: number;
  metin: string;
}

function srtTime(s: string): number {
  const m = s.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return Number.NaN;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4]}`);
}

/** SRT ya da JSON (`[{bas|start, bit|end, metin|text}]`, saniye). */
export function parseSubtitle(text: string): SubtitleLine[] {
  const t = text.trim().replace(/^\uFEFF/, "");
  if (t.startsWith("[") || t.startsWith("{")) {
    const raw = JSON.parse(t) as unknown;
    const dizi = (
      Array.isArray(raw) ? raw : ((raw as { satirlar?: unknown[] }).satirlar ?? [])
    ) as Record<string, unknown>[];
    return dizi.map((s) => ({
      bas: Number(s.bas ?? s.start),
      bit: Number(s.bit ?? s.end),
      metin: String(s.metin ?? s.text ?? ""),
    }));
  }
  return t
    .split(/\r?\n\s*\r?\n/)
    .map((block) => {
      const lines = block.split(/\r?\n/);
      const zi = lines.findIndex((s) => s.includes("-->"));
      if (zi < 0) return null;
      const [b, e] = lines[zi]!.split("-->");
      return {
        bas: srtTime(b!),
        bit: srtTime(e!),
        metin: lines
          .slice(zi + 1)
          .join("\n")
          .trim(),
      };
    })
    .filter((s): s is SubtitleLine => !!s && Number.isFinite(s.bas) && Number.isFinite(s.bit));
}

export interface ReadingProblem {
  bas: number;
  neden: string;
  metin: string;
}

/** Çıta md. 4: ≤ 17 karakter/sn (boşluk ve noktalama dahil), satır ≤ 42 karakter, ≤ 2 satır. */
export function readingProblems(
  lines: SubtitleLine[],
  maxKps = 17,
  maxLine = 42,
): ReadingProblem[] {
  const problem: ReadingProblem[] = [];
  for (const s of lines) {
    const linesText = s.metin.split(/\n/);
    const character = linesText.join(" ").length;
    const duration = s.bit - s.bas;
    const kps = duration > 0 ? character / duration : Number.POSITIVE_INFINITY;
    if (kps > maxKps)
      problem.push({ bas: s.bas, neden: `${kps.toFixed(1)} chars/s`, metin: s.metin });
    if (linesText.length > 2)
      problem.push({ bas: s.bas, neden: `${linesText.length} lines`, metin: s.metin });
    const long = Math.max(...linesText.map((x) => x.length));
    if (long > maxLine)
      problem.push({ bas: s.bas, neden: `line of ${long} characters`, metin: s.metin });
  }
  return problem;
}

/** Kompozisyon planındaki geçişlerden art arda aynı olanlar. Plan: `[{gecis}]` ya da `{sahneler:[{gecis}]}`. */
export function transitionRepeats(plan: unknown): { sira: number; gecis: string }[] {
  const dizi = (
    Array.isArray(plan) ? plan : ((plan as { sahneler?: unknown[] })?.sahneler ?? [])
  ) as Record<string, unknown>[];
  const transitions = dizi.map((s) => String(s.gecis ?? s.transition ?? "")).filter(Boolean);
  const result: { sira: number; gecis: string }[] = [];
  for (let i = 1; i < transitions.length; i++)
    if (transitions[i] === transitions[i - 1]) result.push({ sira: i + 1, gecis: transitions[i]! });
  return result;
}

/** Sayıları normalleştir: "1.200", "1 200", "1,5" → "1200", "1200", "1.5". */
function numbers(text: string): string[] {
  return [...text.matchAll(/\d+(?:[.,\s]\d{3})*(?:[.,]\d+)?/g)].map((m) => {
    let s = m[0].replace(/\s/g, "");
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
    else s = s.replace(",", ".");
    return String(Number(s));
  });
}

/** Ekrandaki/altyazıdaki sayılardan kaynak metninde geçmeyenler (open-edit fikri). */
export function sourcelessNumbers(screen: string, source: string): string[] {
  const k = new Set(numbers(source));
  return [...new Set(numbers(screen))].filter((s) => !k.has(s));
}

/**
 * Dinlenecek riskli anlar (Barty-Bart fikri): sesin olay karşılığı olmayan kesmeler (kesmeye
 * ±2 kare içinde ses yükselişi yok) ve en sert ses sıçramaları. Ajan sesi duyamaz; yalnız bu anlar
 * dinlenir.
 */
export function voiceRiskMoments(
  momentary: MetaFrame[],
  cuts: number[],
  fps: number,
  count = 5,
): { t: number; neden: string }[] {
  const window = 2 / fps + 0.05;
  const M = momentary.filter((k) => Number.isFinite(k.M));
  const rises: { t: number; difference: number }[] = [];
  for (let i = 1; i < M.length; i++) {
    // ~0,2 sn geriye bak (ebur128 momentary 400 ms pencereli, sıçrama yumuşar)
    let j = i - 1;
    while (j > 0 && M[i]!.t - M[j]!.t < 0.2) j--;
    // Sessizlik tabanı -50 LUFS: sessizlikten çıkış "+100 LU" gibi anlamsız sayı vermesin. İlk 0,5 sn
    // ebur128 ısınmasıdır (400 ms pencere dolmadan değer -120 civarı), atlanır.
    if (M[i]!.t < 0.5) continue;
    const difference = Math.max(M[i]!.M!, SILENCE) - Math.max(M[j]!.M!, SILENCE);
    if (difference >= 6) rises.push({ t: M[i]!.t, difference: difference });
  }
  const moments: { t: number; neden: string; agirlik: number }[] = [];
  for (const k of cuts) {
    const near = rises.some((y) => Math.abs(y.t - k) <= window + 0.4);
    if (!near) moments.push({ t: k, neden: "no sound event at the cut", agirlik: 1 });
  }
  for (const y of [...rises].sort((a, b) => b.difference - a.difference).slice(0, count))
    moments.push({
      t: y.t,
      neden: `sudden loudness rise +${y.difference.toFixed(0)} LU`,
      agirlik: y.difference / 10,
    });
  // Yakın anları birleştir, ağırlığa göre ilk `adet`.
  const selected: typeof moments = [];
  for (const a of moments.sort((x, y) => y.agirlik - x.agirlik))
    if (!selected.some((s) => Math.abs(s.t - a.t) < 0.5)) selected.push(a);
  return selected
    .slice(0, count)
    .sort((a, b) => a.t - b.t)
    .map(({ t, neden: reason }) => ({ t: round(t, 2), neden: reason }));
}

// ---------- rapor ----------

export function barTable(title: string, items: Entry[]): string {
  const say = (s: Result) => items.filter((m) => m.sonuc === s).length;
  const measured = items.filter((m) => m.sonuc !== "uygulanmaz").length;
  const summary = `${say("geçti")}/${measured - say("ölçülemedi")} passed · ${say("kaldı")} failed · ${say("ölçülemedi")} unmeasured · ${say("uygulanmaz")} not applicable`;
  const escape = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  return [
    `# Video check — ${title}`,
    "",
    `Summary: ${summary}`,
    "",
    "| Item | Check | Result | Measured value | Location |",
    "|---|---|---|---|---|",
    ...items.map(
      (m) => `| ${m.no} | ${escape(m.ad)} | ${m.sonuc} | ${escape(m.deger)} | ${escape(m.yer)} |`,
    ),
    "",
  ].join("\n");
}

export function summaryLine(items: Entry[]): string {
  return barTable("", items).split("\n")[2]!.replace("Summary: ", "");
}
