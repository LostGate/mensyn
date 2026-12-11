// Sesli modda mikrofon seviye normalizasyonu: kısık konuşma VAD'a ve STT'ye gitmeden hedef düzeye
// yükseltilir. AudioWorklet'te blok blok: 80 ms kayan pencere RMS'i, yavaş sönen zarf, sınırlı
// kazanç, gürültü tabanı. Kazanç blok içinde rampayla değişir (tık yok). Seslendirme çalarken kazanç yükselmez: hoparlörden dönen yankı
// büyütülüp söz sanılmasın. Ölçüm: docs/speaker-verification.md ("Kısık ses").

/** Hedef konuşma RMS'i (int16 ölçeği; ≈ −20 dBFS). */
export const TARGET_RMS = 3000;
/** Bunun altındaki zarf gürültü sayılır; kazanç bu düzeye göre sınırlanır. */
export const NOISE_FLOOR = 150;
/** En fazla kazanç (≈ +20 dB). */
export const MAX_GAIN = 10;

/** Worklet kaynağı (düz JS). Mesaj: `{t:"dondur", acik}`; yolladığı: `{t:"kazanc", kazanc}` (~4/sn). */
export const MICROPHONE_LEVEL_WORKLET = `class MikrofonSeviye extends AudioWorkletProcessor {
  constructor() {
    super();
    const blokSn = 128 / sampleRate;
    this.pencere = new Float64Array(Math.max(1, Math.round(0.08 / blokSn)));
    this.pi = 0; this.toplam = 0;
    this.sonum = Math.pow(0.966, blokSn / 0.08);
    this.yukselis = 1 - Math.pow(0.85, blokSn / 0.08);
    this.zarf = 0; this.kazanc = 1; this.dondur = false;
    this.say = 0; this.bildir = Math.round(0.25 / blokSn);
    this.port.onmessage = (e) => { if (e.data && e.data.t === "dondur") this.dondur = !!e.data.acik; };
  }
  process(girdi, cikti) {
    const g = girdi[0] && girdi[0][0];
    const c = cikti[0][0];
    if (!g) { c.fill(0); return true; }
    let e = 0;
    for (let i = 0; i < g.length; i++) { const v = g[i] * 32768; e += v * v; }
    this.toplam += e - this.pencere[this.pi];
    this.pencere[this.pi] = e;
    this.pi = (this.pi + 1) % this.pencere.length;
    const rms = Math.sqrt(Math.max(0, this.toplam) / (this.pencere.length * g.length));
    this.zarf = Math.max(rms, this.zarf * this.sonum);
    let hedef = Math.min(${MAX_GAIN}, Math.max(1, ${TARGET_RMS} / Math.max(this.zarf, ${NOISE_FLOOR})));
    if (this.dondur) hedef = Math.min(hedef, this.kazanc);
    const eski = this.kazanc;
    this.kazanc = hedef < eski ? hedef : eski + (hedef - eski) * this.yukselis;
    const adim = (this.kazanc - eski) / g.length;
    for (let i = 0; i < g.length; i++) {
      const v = g[i] * (eski + adim * (i + 1));
      c[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    for (let k = 1; k < cikti[0].length; k++) cikti[0][k].set(c);
    if (++this.say >= this.bildir) { this.say = 0; this.port.postMessage({ t: "kazanc", kazanc: this.kazanc }); }
    return true;
  }
}
registerProcessor("mikrofon-seviye", MikrofonSeviye);
`;

export async function setupMicrophoneLevel(ctx: BaseAudioContext): Promise<AudioWorkletNode> {
  const url = URL.createObjectURL(
    new Blob([MICROPHONE_LEVEL_WORKLET], { type: "text/javascript" }),
  );
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  return new AudioWorkletNode(ctx, "mikrofon-seviye", { outputChannelCount: [1] });
}
