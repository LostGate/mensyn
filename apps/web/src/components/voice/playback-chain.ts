// Seslendirme çıkış zinciri: halka tamponu → [cihaz tonu] → yankı kısması → ses seviyesi → çözümleyici.
// Cihaz tonu (Jarvis filtresi, docs/research/jarvis-voice.md): 150 Hz highpass + 8 kHz lowpass,
// 3 kHz'te +2 dB parlaklık, iki kısa yansımalı ~%8 reverb. teslim/ses-ornekleri/6-george-filtreli.mp3 ile
// aynı ayar. Ayar (filtre, seviye) bu cihazda saklanır.
import { PRE_BUFFER_SECONDS, VOICE_RING_WORKLET } from "./voice-ring";

export interface PlaybackSetting {
  /** Cihaz tonu (filtre + hafif reverb). */
  filtre: boolean;
  /** Ana çıkış kazancı (0–1). */
  seviye: number;
}

export const PLAYBACK_KEY = "workspace.ses.calma";
export const DEFAULT_PLAYBACK: PlaybackSetting = { filtre: true, seviye: 0.8 };

export function readPlaybackSetting(raw: string | null): PlaybackSetting {
  try {
    const a = JSON.parse(raw ?? "") as Partial<PlaybackSetting>;
    const level =
      typeof a.seviye === "number" && a.seviye >= 0 && a.seviye <= 1
        ? a.seviye
        : DEFAULT_PLAYBACK.seviye;
    return { filtre: a.filtre !== false, seviye: level };
  } catch {
    return DEFAULT_PLAYBACK;
  }
}

/**
 * Reverb yansımaları: gecikme (sn) ve düzey (kuru sese göre, ortalama ~%8-9). Değerler filtreli mp3
 * örneğinin otokorelasyonundan ölçüldü (35 ms ≈ 0,11; 65 ms ≈ 0,07).
 */
const REFLECTIONS: [number, number][] = [
  [0.035, 0.11],
  [0.065, 0.07],
];

/** Yalnızca iki kısa yansıma içeren küçük impulse (kuru ses ayrı yoldan geçer). */
export function generateImpulse(speed: number): Float32Array {
  const ir = new Float32Array(Math.round(speed * 0.07));
  for (const [seconds, level] of REFLECTIONS) ir[Math.round(seconds * speed)] = level;
  return ir;
}

export interface PlaybackChain {
  /** Halka tamponu (AudioWorklet). */
  ring: AudioWorkletNode;
  /** Yankı kısması için (aday araya girme). */
  compression: GainNode;
  analysis: AnalyserNode;
  apply: (a: PlaybackSetting) => void;
}

export async function setupPlaybackChain(
  ctx: BaseAudioContext,
  sourceSpeed: number,
  target: AudioNode,
  setting: PlaybackSetting,
): Promise<PlaybackChain> {
  const url = URL.createObjectURL(new Blob([VOICE_RING_WORKLET], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const ring = new AudioWorkletNode(ctx, "ses-halkasi", {
    numberOfInputs: 0,
    outputChannelCount: [1],
    processorOptions: { sourceSpeed, preBufferSeconds: PRE_BUFFER_SECONDS },
  });

  const hp = new BiquadFilterNode(ctx, { type: "highpass", frequency: 150, Q: Math.SQRT1_2 });
  const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 8000, Q: Math.SQRT1_2 });
  const bright = new BiquadFilterNode(ctx, { type: "peaking", frequency: 3000, Q: 1, gain: 2 });
  hp.connect(lp).connect(bright);
  const ir = generateImpulse(ctx.sampleRate);
  const irBuf = ctx.createBuffer(1, ir.length, ctx.sampleRate);
  irBuf.copyToChannel(ir as Float32Array<ArrayBuffer>, 0);
  const reverb = new ConvolverNode(ctx, { buffer: irBuf, disableNormalization: true });
  bright.connect(reverb);

  const compression = new GainNode(ctx, { gain: 1 });
  const level = new GainNode(ctx, { gain: setting.seviye });
  const analysis = new AnalyserNode(ctx, { fftSize: 256 });
  // Filtre + yansıma sesi ~%12 yükseltiyor; denge, aç/kapa ederken yüksekliği aynı tutar.
  const balance = new GainNode(ctx, { gain: 0.89 });
  bright.connect(balance);
  reverb.connect(balance);
  balance.connect(compression);
  compression.connect(level).connect(analysis).connect(target);

  let filter: boolean | null = null;
  const apply = (a: PlaybackSetting) => {
    level.gain.setTargetAtTime(a.seviye, ctx.currentTime, 0.03);
    if (a.filtre === filter) return;
    filter = a.filtre;
    ring.disconnect();
    ring.connect(a.filtre ? hp : compression);
  };
  apply(setting);
  return { ring, compression, analysis, apply };
}
