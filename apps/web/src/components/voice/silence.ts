// Sesli modda kendiliğinden kapanma: son konuşmadan (asistanın son sesi ya da modun açılışı) bu kadar
// süre geçince mod kapanır ([[sesli-kapat]] ile aynı yumuşak çıkış). Asistan düşünürken/konuşurken ve kullanıcı konuşurken sayaç bekler ama sıfırlanmaz:
// cevaplanmayan sözler (sessiz cevap, konuşmacı reddi, yankı) modu açık tutmaz. Süre ayardan gelir.
import type { VoiceStatus } from "@workspace/shared";

/** Varsayılan süre (ms). */
export const SILENCE_MS = 60_000;
/** Ayar seçenekleri (sn). */
export const SILENCE_OPTIONS_SECONDS = [30, 60, 120, 300] as const;
export const SILENCE_KEY = "workspace.ses.sessizlik";

// Takip penceresi (Alexa Follow-up / Google Continued Conversation): asistanın sesi bittikten (ya da
// mod açıldıktan) sonra bu süre içinde başlayan söz ona yönelik sayılır. Dışındaki söz yalnız açıkça
// hitap ediyorsa cevaplanır; karar sunucuya `basla.pencere` ile gider.
/** Varsayılan pencere (ms). */
export const FOLLOW_UP_WINDOW_MS = 10_000;
/** Ayar seçenekleri (sn). */
export const FOLLOW_UP_OPTIONS_SECONDS = [5, 10, 15, 20, 30] as const;
export const FOLLOW_UP_KEY = "workspace.ses.takip";

/** Kayıtlı pencere (sn, localStorage metni) ms olarak; geçersizse varsayılan. */
export function readFollowUpDuration(raw: string | null): number {
  const seconds = Number(raw);
  return raw && Number.isFinite(seconds) && seconds >= 1 && seconds <= 120
    ? seconds * 1000
    : FOLLOW_UP_WINDOW_MS;
}

/** Kayıtlı süre (sn, localStorage metni) ms olarak; geçersizse varsayılan. */
export function readSilenceDuration(raw: string | null): number {
  const seconds = Number(raw);
  return raw && Number.isFinite(seconds) && seconds >= 10 && seconds <= 3600
    ? seconds * 1000
    : SILENCE_MS;
}

/**
 * Sayaç işlesin mi: yalnızca boşta dinlerken (çalan ses yok, sunucu dinliyor, söz sürmüyor ve
 * biten sözün sunucu kararı beklenmiyor).
 */
export function silenceActive(d: {
  playing: boolean;
  serverStatus: VoiceStatus;
  konusuyor: boolean;
  utterancePending?: boolean;
}): boolean {
  return !d.playing && !d.konusuyor && !d.utterancePending && d.serverStatus === "dinliyor";
}

/** Tek zamanlayıcılı sayaç; `guncelle` her durum değişiminde çağrılır. */
export class SilenceCounter {
  private t: ReturnType<typeof setTimeout> | null = null;
  private lastSpeech: number;
  private assistantWasSpeaking = false;

  constructor(
    private readonly done: () => void,
    private durationMs = SILENCE_MS,
    private readonly now: () => number = Date.now,
  ) {
    this.lastSpeech = now();
  }

  /**
   * `bosta`: boşta dinleniyor (sayaç işler). `asistan`: asistanın sesi çalıyor; çaldığı sürece ve
   * bittiği an son konuşma sayılır.
   */
  update(idle: boolean, assistant = false): void {
    if (assistant || this.assistantWasSpeaking) this.lastSpeech = this.now();
    this.assistantWasSpeaking = assistant;
    if (!idle) this.durdur();
    else if (this.t === null) this.setup();
  }

  /** Süre değişti (ayar): işleyen sayaç yeni süreyle kurulur. */
  setDuration(ms: number): void {
    this.durationMs = ms;
    if (this.t === null) return;
    this.durdur();
    this.setup();
  }

  /** Sayaç bekler (kullanıcı konuşuyor ya da mod kapanıyor); son konuşma anı korunur. */
  durdur(): void {
    if (this.t !== null) clearTimeout(this.t);
    this.t = null;
  }

  /**
   * Şimdi başlayan söz takip penceresinde mi: asistan konuşuyor ya da son konuşmadan (asistanın son
   * sesi ya da modun açılışı) bu yana `pencereMs` geçmedi. Sessiz geçen söz son konuşmayı yenilemez.
   */
  windowInside(windowMs: number): boolean {
    return this.assistantWasSpeaking || this.now() - this.lastSpeech <= windowMs;
  }

  get isliyor(): boolean {
    return this.t !== null;
  }

  private setup(): void {
    const remaining = Math.max(0, this.lastSpeech + this.durationMs - this.now());
    this.t = setTimeout(() => {
      this.t = null;
      this.done();
    }, remaining);
  }
}
