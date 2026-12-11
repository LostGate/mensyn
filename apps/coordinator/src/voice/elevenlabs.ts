// ElevenLabs istemcisi (yalnızca sunucu): akışlı Scribe (konuşma → yazı), Flash TTS (yazı → PCM akışı)
// ve kredi. Anahtar ortamdan okunur; tarayıcıya gitmez, günlüğe yazılmaz (hata metinleri süzülür).
import WebSocket from "ws";

const API = "https://api.elevenlabs.io";
const STT_URL = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
/** Sesli modun tek sesi: ElevenLabs hazır sesi "Jessica" (çok dilli). Ses seçimi yok (2026-12-01). */
export const VOICE_ID = "cgSgspJ2msm6clMCkdW9";
export const TTS_SAMPLING = 24_000;
export const STT_SAMPLING = 16_000;
// Anahtar terim (keyterms) kullanılmıyor: gürültülü ya da kırpık seste Scribe terim listesini
// metin olarak "uyduruyordu" (ör. "kullanıcı, <proje adı>, Workspace, koordinatör…"). Ölçüm: docs/stt-accuracy.md.

export class VoiceError extends Error {
  constructor(
    message: string,
    /** Arayüzde gösterilecek kısa neden. */
    readonly tur: "kredi" | "anahtar" | "ag" | "diger",
  ) {
    super(message);
  }
}

export function voiceKey(): string | null {
  return process.env.ELEVENLABS_API_KEY?.trim() || null;
}

/** Seslendirme sesi: her zaman tek ses (eski `ses.kimlik` ayarı ve ELEVENLABS_VOICE_ID yok sayılır). */
export function voiceId(): string {
  return VOICE_ID;
}

/** HTTP hata gövdesinden anahtarsız, kısa açıklama. */
async function errorOf(res: Response): Promise<VoiceError> {
  let detail = "";
  try {
    const j = (await res.json()) as { detail?: { code?: string; message?: string } | string };
    detail = typeof j.detail === "string" ? j.detail : (j.detail?.code ?? j.detail?.message ?? "");
  } catch {
    // gövde yok
  }
  const tur =
    res.status === 401
      ? "anahtar"
      : res.status === 402 || res.status === 429 || /quota|credit|limit/i.test(detail)
        ? "kredi"
        : "diger";
  return new VoiceError(
    `ElevenLabs ${res.status}${detail ? ` (${detail.slice(0, 120)})` : ""}`,
    tur,
  );
}

export interface Credit {
  kullanilan: number;
  limit: number;
  /** Karakter hakkının yenileneceği an (ISO). */
  sifirlanma: string | null;
  plan: string;
}

export async function readCredit(): Promise<Credit> {
  const key = voiceKey();
  if (!key) throw new VoiceError("ELEVENLABS_API_KEY is not set", "anahtar");
  const res = await fetch(`${API}/v1/user/subscription`, { headers: { "xi-api-key": key } });
  if (!res.ok) throw await errorOf(res);
  const j = (await res.json()) as {
    character_count?: number;
    character_limit?: number;
    next_character_count_reset_unix?: number;
    tier?: string;
  };
  return {
    kullanilan: j.character_count ?? 0,
    limit: j.character_limit ?? 0,
    sifirlanma: j.next_character_count_reset_unix
      ? new Date(j.next_character_count_reset_unix * 1000).toISOString()
      : null,
    plan: j.tier ?? "",
  };
}

/**
 * Metni seslendirir; 24 kHz mono PCM16 parçaları geldikçe `parca` ile verir. İptal `signal` ile.
 * Dönüş: toplam bayt.
 */
export async function voice(
  text: string,
  part: (pcm: Buffer) => void,
  signal?: AbortSignal,
): Promise<number> {
  const key = voiceKey();
  if (!key) throw new VoiceError("ELEVENLABS_API_KEY is not set", "anahtar");
  let res: Response;
  try {
    res = await fetch(
      `${API}/v1/text-to-speech/${voiceId()}/stream?output_format=pcm_${TTS_SAMPLING}&optimize_streaming_latency=3`,
      {
        method: "POST",
        headers: { "xi-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ text: text, model_id: "eleven_flash_v2_5", language_code: "tr" }),
        ...(signal ? { signal } : {}),
      },
    );
  } catch (err) {
    if (signal?.aborted) return 0;
    throw new VoiceError(`TTS request failed: ${(err as Error).message}`, "ag");
  }
  if (!res.ok || !res.body) throw await errorOf(res);
  let toplam = 0;
  // PCM16 çift bayt: parça sınırında kalan tek bayt sonraki parçaya eklenir.
  let now: Buffer | null = null;
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      let buf = Buffer.from(chunk);
      if (now) {
        buf = Buffer.concat([now, buf]);
        now = null;
      }
      if (buf.length % 2) {
        now = buf.subarray(buf.length - 1);
        buf = buf.subarray(0, buf.length - 1);
      }
      if (buf.length) {
        toplam += buf.length;
        part(buf);
      }
    }
  } catch (err) {
    if (signal?.aborted) return toplam;
    throw new VoiceError(`TTS stream was cut off: ${(err as Error).message}`, "ag");
  }
  return toplam;
}

/** Hata sayılan Scribe ileti türleri (adında "error" geçmeyenler de var). */
const STT_ERRORS = new Set([
  "auth_error",
  "quota_exceeded",
  "commit_throttled",
  "unaccepted_terms",
  "rate_limited",
  "queue_overflow",
  "resource_exhausted",
  "session_time_limit_exceeded",
  "input_error",
  "invalid_request",
  "chunk_size_exceeded",
  "insufficient_audio_activity",
  "transcriber_error",
]);
/** Scribe'a tek iletide giden en küçük ses (100 ms); belge 0,1–1 sn'lik parçalar öneriyor. */
const STT_PART_BYTE = (STT_SAMPLING * 2) / 10;

/**
 * Akışlı konuşma → yazı oturumu (tek söz). Ses parçaları geldikçe gönderilir; `bitir` commit eder ve
 * kesinleşen metni verir. Bağlantı açılana kadar gelen parçalar bekletilir.
 *
 * Uzun söz: Scribe manuel modda da ~36 sn biriken seste kendiliğinden commit eder. Bu ara kesinleşmeler
 * biriktirilir, oturum açık kalır; `bitir`in sonucu hepsinin birleşimidir. (Eskiden ilk commit'te
 * bağlantı kapanıyor, kalan ses kayboluyor ve `bitir` zaman aşımına düşüyordu.)
 */
export class WordSession {
  private readonly ws: WebSocket;
  private acik = false;
  private readonly bekleyen: string[] = [];
  private sonuc: ((text: string) => void) | null = null;
  private hata: ((e: VoiceError) => void) | null = null;
  private kapandi = false;
  private failed: VoiceError | null = null;
  /** Kendiliğinden kesinleşen (ara commit) parçalar. */
  private readonly kesin: string[] = [];
  /** Henüz gönderilmemiş küçük parçalar (100 ms dolunca gider). */
  private accumulated: Buffer[] = [];
  private accumulatedByte = 0;

  constructor(
    private readonly partial: (text: string) => void,
    /** Testler için Scribe adresi. */
    url = STT_URL,
  ) {
    const key = voiceKey();
    if (!key) throw new VoiceError("ELEVENLABS_API_KEY is not set", "anahtar");
    const q = new URLSearchParams({
      model_id: "scribe_v2_realtime",
      language_code: "tur",
      audio_format: `pcm_${STT_SAMPLING}`,
      commit_strategy: "manual",
    });
    this.ws = new WebSocket(`${url}?${q}`, { headers: { "xi-api-key": key } });
    this.ws.on("open", () => {
      this.acik = true;
      for (const m of this.bekleyen.splice(0)) this.ws.send(m);
    });
    this.ws.on("message", (data) => {
      let m: { message_type?: string; text?: string; error?: string };
      try {
        m = JSON.parse(String(data)) as typeof m;
      } catch {
        return;
      }
      const tur = m.message_type ?? "";
      if (tur === "partial_transcript" && m.text) this.partial(this.combined(m.text));
      else if (tur === "committed_transcript") this.finalized(m.text ?? "");
      else if (STT_ERRORS.has(tur) || tur.includes("error")) {
        const reason = String(m.error ?? tur);
        this.fail(
          new VoiceError(
            `STT error: ${reason.slice(0, 120)}`,
            tur === "quota_exceeded" || /quota|credit|limit/i.test(reason) ? "kredi" : "diger",
          ),
        );
      }
    });
    this.ws.on("unexpected-response", (_req, res) => {
      const tur = res.statusCode === 401 ? "anahtar" : res.statusCode === 402 ? "kredi" : "diger";
      this.fail(new VoiceError(`STT connection refused (${res.statusCode})`, tur));
    });
    this.ws.on("error", (e) =>
      this.fail(new VoiceError(`STT connection error: ${e.message}`, "ag")),
    );
    this.ws.on("close", () => {
      this.kapandi = true;
      // Sonuçtan önce kapanma: `bitir` 8 sn beklemek yerine hemen hata (ya da eldeki metni) alır.
      this.fail(new VoiceError("STT connection closed before a result arrived", "ag"));
    });
  }

  private combined(son = ""): string {
    return [...this.kesin, son.trim()].filter(Boolean).join(" ");
  }

  private finalized(text: string): void {
    const result = this.sonuc;
    if (!result) {
      // Ara commit (uzun söz): metin saklanır, oturum sürer.
      if (text.trim()) this.kesin.push(text.trim());
      return;
    }
    this.sonuc = null;
    this.hata = null;
    result(this.combined(text));
    this.kapat();
  }

  private fail(e: VoiceError): void {
    if (this.sonuc && this.kesin.length) {
      // Kuyruk kısmı kayboldu ama söz büyük ölçüde elde: eldekiyle devam edilir.
      const result = this.sonuc;
      this.sonuc = null;
      this.hata = null;
      result(this.combined());
      this.kapat();
      return;
    }
    this.failed ??= e;
    this.hata?.(e);
    this.sonuc = null;
    this.hata = null;
    this.kapat();
  }

  private sendChunk(chunk: Buffer, commit: boolean): void {
    if (this.kapandi) return;
    const m = JSON.stringify({
      message_type: "input_audio_chunk",
      audio_base_64: chunk.toString("base64"),
      commit,
      sample_rate: STT_SAMPLING,
    });
    if (this.acik) this.ws.send(m);
    else this.bekleyen.push(m);
  }

  private empty(commit: boolean): void {
    const buf = Buffer.concat(this.accumulated);
    this.accumulated = [];
    this.accumulatedByte = 0;
    if (buf.length || commit) this.sendChunk(buf, commit);
  }

  /** 16 kHz mono PCM16 parça. */
  gonder(pcm: Buffer): void {
    if (!pcm.length) return;
    this.accumulated.push(pcm);
    this.accumulatedByte += pcm.length;
    if (this.accumulatedByte >= STT_PART_BYTE) this.empty(false);
  }

  /** Sözü bitirir; kesinleşen metni (ara commit'lerle birlikte) döndürür. */
  bitir(timeoutMs = 8000): Promise<string> {
    if (this.failed && !this.kesin.length) return Promise.reject(this.failed);
    // Bağlantı gittiyse eldeki yeterli. (Ara commit'ten sonra ses kalmadıysa boş commit'in hatası ya da
    // boş sonucu da eldekini verir.)
    if (this.kapandi || this.failed) {
      this.kapat();
      return Promise.resolve(this.combined());
    }
    return new Promise<string>((resolve, reject) => {
      const t = setTimeout(() => {
        if (this.kesin.length) {
          resolve(this.combined());
          this.sonuc = this.hata = null;
        } else reject(new VoiceError("STT timed out", "ag"));
        this.kapat();
      }, timeoutMs);
      this.sonuc = (text) => {
        clearTimeout(t);
        resolve(text.trim());
      };
      this.hata = (e) => {
        clearTimeout(t);
        reject(e);
      };
      this.empty(true);
    });
  }

  kapat(): void {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      try {
        this.ws.close();
      } catch {
        // zaten kapanıyor
      }
    }
  }
}
