// Konuşmacı doğrulama: sesli modda yalnızca kullanıcının sözleri koordinatöre gider. Söz (16 kHz)
// → Kaldi fbank (80 mel) → CAM++ gömmesi (192) → tanıtılan seslerin ortalamasıyla kosinüs benzerliği.
// Model: 3D-Speaker CAM++ zh_en common advanced (Apache-2.0), sherpa-onnx ONNX dönüşümü. Her şey yerelde.
// Ölçüm: docs/speaker-verification.md.
import type { OrtSession, MakeTensor } from "@/lib/speaker/ort";

export const SAMPLING = 16_000;
const MEL = 80;
const WINDOW = 400; // 25 ms
const SCROLL = 160; // 10 ms
const FFT = 512;
/** Gömme için kullanılan en uzun ses (uzun sözlerde hız için ortadaki 5 sn; 2 sn'de bile ayırt ediyor). */
const LONGEST = SAMPLING * 5;
/** Tanıtma için en kısa ses; doğrulamada bundan kısa sözler "kısa söz" kuralıyla karar verir. */
export const SHORTEST = Math.round(SAMPLING * 0.8);
/** Doğrulanabilecek en kısa söz ("evet", "dur"); daha kısası tek hece/gürültü sayılır. */
export const SHORTEST_WORD = Math.round(SAMPLING * 0.3);

let melFilter: Float32Array[] | null = null;
let povey: Float32Array | null = null;

/** Kaldi mel filtre bankası (20 Hz – Nyquist, üçgen, mel = 1127·ln(1+f/700)). */
function filters(): Float32Array[] {
  if (melFilter) return melFilter;
  const mel = (f: number) => 1127 * Math.log(1 + f / 700);
  const lo = mel(20);
  const hi = mel(SAMPLING / 2);
  const d = (hi - lo) / (MEL + 1);
  const bins = FFT / 2;
  melFilter = [];
  for (let m = 0; m < MEL; m++) {
    const sol = lo + m * d;
    const middle = sol + d;
    const right = middle + d;
    const w = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      const x = mel((SAMPLING * k) / FFT);
      if (x > sol && x < right)
        w[k] = x <= middle ? (x - sol) / (middle - sol) : (right - x) / (right - middle);
    }
    melFilter.push(w);
  }
  return melFilter;
}

function win(): Float32Array {
  if (povey) return povey;
  povey = new Float32Array(WINDOW);
  for (let i = 0; i < WINDOW; i++)
    povey[i] = Math.pow(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)), 0.85);
  return povey;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let l = 2; l <= n; l <<= 1) {
    const a = (-2 * Math.PI) / l;
    for (let i = 0; i < n; i += l)
      for (let k = 0; k < l / 2; k++) {
        const c = Math.cos(a * k);
        const s = Math.sin(a * k);
        const p = i + k + l / 2;
        const xr = re[p]! * c - im[p]! * s;
        const xi = re[p]! * s + im[p]! * c;
        re[p] = re[i + k]! - xr;
        im[p] = im[i + k]! - xi;
        re[i + k]! += xr;
        im[i + k]! += xi;
      }
  }
}

/**
 * Kaldi (torchaudio.compliance.kaldi.fbank varsayılanları) log-mel: snip_edges, DC çıkarma, 0,97 ön
 * vurgu, povey penceresi, güç spektrumu; ardından zaman ortalaması çıkarılır (global-mean).
 * Dönüş: T × 80 (satır düzeni).
 */
export function fbank(voice: Float32Array): { veri: Float32Array; frame: number } {
  const frame = voice.length < WINDOW ? 0 : 1 + Math.floor((voice.length - WINDOW) / SCROLL);
  const out = new Float32Array(frame * MEL);
  const w = win();
  const f = filters();
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const power = new Float64Array(FFT / 2);
  for (let t = 0; t < frame; t++) {
    const o = t * SCROLL;
    let ort = 0;
    for (let i = 0; i < WINDOW; i++) ort += voice[o + i]!;
    ort /= WINDOW;
    re.fill(0);
    im.fill(0);
    for (let i = WINDOW - 1; i >= 0; i--) {
      const x = voice[o + i]! - ort;
      const previous = i > 0 ? voice[o + i - 1]! - ort : x;
      re[i] = (x - 0.97 * previous) * w[i]!;
    }
    fft(re, im);
    for (let k = 0; k < FFT / 2; k++) power[k] = re[k]! * re[k]! + im[k]! * im[k]!;
    for (let m = 0; m < MEL; m++) {
      const fm = f[m]!;
      let e = 0;
      for (let k = 0; k < FFT / 2; k++) e += fm[k]! * power[k]!;
      out[t * MEL + m] = Math.log(Math.max(e, 1.1920929e-7));
    }
  }
  for (let m = 0; m < MEL; m++) {
    let s = 0;
    for (let t = 0; t < frame; t++) s += out[t * MEL + m]!;
    s /= Math.max(1, frame);
    for (let t = 0; t < frame; t++) out[t * MEL + m]! -= s;
  }
  return { veri: out, frame };
}

/** Sessiz baş ve sonu kırpar (enerji eşiği), çok uzunsa ortasını alır. */
export function trim(voice: Float32Array): Float32Array {
  const block = 320;
  let peak = 0;
  const en: number[] = [];
  for (let i = 0; i + block <= voice.length; i += block) {
    let t = 0;
    for (let j = i; j < i + block; j++) t += voice[j]! * voice[j]!;
    const r = Math.sqrt(t / block);
    en.push(r);
    peak = Math.max(peak, r);
  }
  const threshold = peak * 0.05;
  let a = 0;
  while (a < en.length && en[a]! < threshold) a++;
  let b = en.length;
  while (b > a && en[b - 1]! < threshold) b--;
  let y = voice.subarray(a * block, b * block);
  if (y.length > LONGEST) {
    const o = Math.floor((y.length - LONGEST) / 2);
    y = y.subarray(o, o + LONGEST);
  }
  return y;
}

export function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}

/**
 * Söz uzunluğuna göre etkin eşik (kırpılmış ses). 0,8 sn'den kısa sözlerde ("evet", "tamam", "dur")
 * benzerlik güvenilir değildir: sabit düşük eşik kullanılır, son 20 sn içinde uzun bir söz
 * doğrulanmışsa biraz daha gevşer. Ölçüm (docs/speaker-verification.md): müzik 0,4–0,8 sn
 * kesitlerde en fazla 0,26; kullanıcının medyanı 0,40–0,57.
 */
export function activeThreshold(
  threshold: number,
  exampleCount: number,
  nearVerified = false,
): number {
  if (exampleCount < SHORTEST)
    return Math.min(threshold, nearVerified ? SHORT_THRESHOLD_NEAR : SHORT_THRESHOLD);
  return exampleCount < SHORT_WORD ? threshold - SHORT_WORD_SHARE : threshold;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

/** Tanıtılan gömmelerin ortalaması (birim uzunlukta). */
export function center(embeddings: Float32Array[]): Float32Array {
  const m = new Float32Array(embeddings[0]!.length);
  for (const g of embeddings) for (let i = 0; i < m.length; i++) m[i]! += g[i]!;
  return normalize(m);
}

/** Söz için birim gömme; söz `enKisa`dan kısaysa null. */
export async function extractEmbedding(
  model: OrtSession,
  tensor: MakeTensor,
  voice: Float32Array,
  shortest = SHORTEST,
): Promise<Float32Array | null> {
  const y = trim(voice);
  if (y.length < shortest) return null;
  const { veri: data, frame } = fbank(y);
  const r = await model.run({ [model.inputNames[0]!]: tensor(data, [1, frame, MEL]) });
  return normalize(new Float32Array(r[model.outputNames[0]!]!.data as Float32Array));
}

export const SPEAKER_KEY = "workspace.ses.konusmaci";
/** Varsayılan eşik: docs/speaker-verification.md'deki ölçümle seçildi. */
export const DEFAULT_THRESHOLD = 0.45;
/** 1,5 sn'den kısa sözlerde benzerlik doğal olarak düşer; eşik bu kadar gevşer. */
export const SHORT_WORD_SHARE = 0.05;
const SHORT_WORD = SAMPLING * 1.5;
/** 0,3–0,8 sn sözlerde eşik; yakında (20 sn) uzun bir söz doğrulanmışsa daha düşük. */
export const SHORT_THRESHOLD = 0.3;
export const SHORT_THRESHOLD_NEAR = 0.25;
/** Kısa sözler için "yakında doğrulanmış" süresi. */
export const NEAR_VERIFY_MS = 20_000;

export interface SpeakerRecord {
  /** Tanıtma cümlelerinin birim gömmeleri. */
  gommeler: number[][];
  esik: number;
  /** Doğrulama açık mı (tanıtma varsa varsayılan açık). */
  acik: boolean;
}

export function readSpeaker(raw: string | null): SpeakerRecord | null {
  try {
    const k = JSON.parse(raw ?? "") as Partial<SpeakerRecord>;
    if (!Array.isArray(k.gommeler) || !k.gommeler.length) return null;
    const threshold =
      typeof k.esik === "number" && k.esik > 0 && k.esik < 1 ? k.esik : DEFAULT_THRESHOLD;
    return { gommeler: k.gommeler, esik: threshold, acik: k.acik !== false };
  } catch {
    return null;
  }
}
