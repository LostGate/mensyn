// Konuşmanın bittiğine karar (endpoint). VAD bir bölütü BOLUT_SONU_MS sessizlikte bitirir; söz hemen
// sunucuya "bitti" diye gitmez. Kısmi yazıya bakılır: tamamlanmış görünüyorsa kısa, yarım görünüyorsa
// (bağlaç, "eee" gibi duraksama, virgül) uzun beklenir. Beklerken konuşma sürerse yeni bölüt aynı söze
// eklenir; böylece cümleler arasındaki duraksama sözü bölmez, susunca cevap gereksiz gecikmez.

/** VAD bölüt sonu (MicVAD redemptionMs): bu kadar sessizlik bölütü bitirir. */
export const SEGMENT_END_MS = 800;
/** Tamamlanmış görünen sözde bölüt sonundan sonra ek bekleme (toplam ≈ 1,1 sn sessizlik). */
export const COMPLETE_EXTRA_MS = 300;
/** Yarım görünen sözde bölüt sonundan sonra toplam ek bekleme (toplam ≈ 2,3 sn sessizlik). */
export const PARTIAL_EXTRA_MS = 1500;

/** Söz bu kelimelerle biterse cümle sürüyor sayılır: bağlaçlar ve duraksama sesleri. */
const HALF_LAST_WORDS = new Set([
  // duraksama
  "e",
  "ee",
  "eee",
  "eeee",
  "ı",
  "ıı",
  "ııı",
  "ıııı",
  "hmm",
  "hm",
  "mmm",
  "şey",
  "yani",
  "hani",
  // bağlaç ve devam bekleten sözcükler
  "ve",
  "ile",
  "ama",
  "fakat",
  "ancak",
  "lakin",
  "veya",
  "yahut",
  "ya",
  "yada",
  "çünkü",
  "ki",
  "de",
  "da",
  "hem",
  "eğer",
  "mesela",
  "örneğin",
  "şöyle",
  "bir",
  "en",
]);

/** Kısmi yazı yarım bir cümle gibi mi bitiyor? Boş yazı yarım sayılmaz (beklemek için kanıt yok). */
export function isHalf(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (/(,|;|:|…|\.\.\.|-)$/.test(t)) return true;
  if (/[.?!]$/.test(t)) return false;
  const words = t.toLocaleLowerCase("tr").split(/\s+/);
  const last = words[words.length - 1]!.replace(/[^\p{L}]/gu, "");
  // Uzatılmış duraksama: "eeeee", "ıııı", "hımm".
  if (/^(e{2,}|ı{2,}|h?ı*m{2,}|hı+m+)$/u.test(last)) return true;
  return HALF_LAST_WORDS.has(last);
}

/** Bölüt sonundan sonra beklenecek toplam ek süre. */
export function extraWait(text: string): number {
  return isHalf(text) ? PARTIAL_EXTRA_MS : COMPLETE_EXTRA_MS;
}

interface Timer {
  set: (fn: () => void, ms: number) => number;
  clear: (id: number) => void;
}

const WINDOW_TIMER: Timer = {
  set: (fn, ms) => window.setTimeout(fn, ms),
  clear: (id) => window.clearTimeout(id),
};

/**
 * Bölüt bitince sözü bekletir; süre dolunca `bitir` bölütlerin sesiyle çağrılır. Beklerken konuşma
 * başlarsa (`basladi` true döner) söz sürer, yeni bölüt eklenir. Yarım/tamam kararı `TAMAM_EK_MS`
 * sonunda verilir: yazıya çevirme son kelimeleri biraz geç getirir.
 */
export class SpeechEndWaiter {
  private voices: Float32Array[] = [];
  private zaman: number | null = null;
  private isWaiting = false;

  constructor(
    private readonly text: () => string,
    private readonly finish: (voices: Float32Array[]) => void,
    private readonly z: Timer = WINDOW_TIMER,
  ) {}

  /** Söz bitmek üzere bekletiliyor (bölüt bitti, devamı bekleniyor). */
  get bekliyor(): boolean {
    return this.isWaiting;
  }

  /** VAD bölütü bitti. */
  segmentDone(voice: Float32Array): void {
    this.voices.push(voice);
    this.isWaiting = true;
    this.setup();
  }

  /** Konuşma başladı: bekleyen söz varsa sürer (true), yoksa yeni söz (false). */
  basladi(): boolean {
    if (!this.isWaiting) return false;
    this.durdur();
    this.isWaiting = false;
    return true;
  }

  /** Söz sürerken yeni bölüt yanlış alarm çıktı: önceki bölütlerle bitirme beklenir (true). */
  falseAlarm(): boolean {
    if (this.voices.length === 0) return false;
    this.isWaiting = true;
    this.setup();
    return true;
  }

  /** Bekleyen sözü bırakır (mod kapandı). */
  clear(): void {
    this.durdur();
    this.voices = [];
    this.isWaiting = false;
  }

  private setup(): void {
    this.durdur();
    this.zaman = this.z.set(() => {
      const remaining = extraWait(this.text()) - COMPLETE_EXTRA_MS;
      if (remaining <= 0) this.end();
      else this.zaman = this.z.set(() => this.end(), remaining);
    }, COMPLETE_EXTRA_MS);
  }

  private durdur(): void {
    if (this.zaman !== null) this.z.clear(this.zaman);
    this.zaman = null;
  }

  private end(): void {
    this.zaman = null;
    const voices = this.voices;
    this.voices = [];
    this.isWaiting = false;
    this.finish(voices);
  }
}
