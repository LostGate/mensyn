"use client";

// Sesli konuşma modu (koordinatör sohbeti): mikrofon → Silero VAD (tarayıcıda) → /ses ws'ye 16 kHz
// PCM16 → sunucuda Scribe + koordinatör + Flash TTS → 24 kHz PCM16 geri gelir ve çalınır.
// Araya girme: seslendirme sırasında konuşma başlarsa ses kesilir, sunucuya "kes" gider.
// ElevenLabs anahtarı tarayıcıya hiç gelmez; tarayıcı yalnızca yerel ws ile konuşur.
import { voiceText } from "@/lib/strings-extra";
import { readLastProject } from "@/lib/last-project";
import { wsAddress } from "@workspace/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  isInterrupting,
  VOICE_EXIT_SAMPLING,
  VOICE_WS_PATH,
  withProjectPath,
  type VoiceStatus,
  type VoiceClientMessage,
  type VoiceCredit,
  type VoiceServerMessage,
} from "@workspace/shared";
import {
  PLAYBACK_KEY,
  readPlaybackSetting,
  setupPlaybackChain,
  type PlaybackSetting,
  type PlaybackChain,
} from "./playback-chain";
import { NEAR_VERIFY_MS } from "@/lib/speaker/verifier";
import { verify, readRecord, speakerModel, type SpeakerDecision } from "./speaker";
import { SEGMENT_END_MS, SpeechEndWaiter } from "./speech-end";
import { setupMicrophoneLevel } from "./microphone-level";
import { PRE_BUFFER_SECONDS } from "./voice-ring";
import {
  SILENCE_KEY,
  SilenceCounter,
  silenceActive,
  readSilenceDuration,
  FOLLOW_UP_KEY,
  readFollowUpDuration,
} from "./silence";

export type SpeechStatus = "kapali" | "hazirlaniyor" | VoiceStatus;

export interface SpeechMode {
  durum: SpeechStatus;
  /** Konuşurken ara yazı ya da son söz. */
  soz: string;
  /** Seslendirilen cevap (altyazı). */
  cevap: string;
  hata: string | null;
  kredi: VoiceCredit | null;
  /** Son ölçülen gecikme: konuşma bitişi → ilk ses (ms). */
  delay: number | null;
  /** Görselleştirici için: mikrofon ve çalan ses çözümleyicileri. */
  entryAnalysis: AnalyserNode | null;
  exitAnalysis: AnalyserNode | null;
  ac: () => void;
  kapat: () => void;
  change: () => void;
  closeError: () => void;
  /** Kapanış animasyonu sürüyor (katman söner). */
  closing: boolean;
  /** Çalma ayarı (cihaz tonu, ses seviyesi); bu cihazda saklanır. */
  playback: PlaybackSetting;
  changePlayback: (newValue: Partial<PlaybackSetting>) => void;
  /** Son konuşmadan bu kadar sn sonra mod kapanır, uyandırma beklenir; bu cihazda saklanır. */
  silenceSeconds: number;
  changeSilence: (seconds: number) => void;
  /** Asistanın sesinden sonra bu kadar sn içindeki söz ona yönelik sayılır (takip penceresi). */
  followUpSeconds: number;
  changeFollowUp: (seconds: number) => void;
  /** Son sözün tanıtılan sese benzerliği (doğrulama açıksa; ayar kutusunda gösterilir). */
  lastSimilarity: number | null;
  /** Konuşulan proje oturumu (null = genel); açık oturum yeni projeye yeniden bağlanır. */
  setProject: (project: string | null) => void;
}

const ASSET = "/api/voice/asset/";
/**
 * Konuşma başlamadan önceki kısım da yazıya girsin (≈ 640 ms). Yumuşak başlayan hecelerde VAD geç
 * tetiklenir; başı kırpılan söz ilk kelimeyi bozuyordu ("kapanmadı" → "almadım"). docs/stt-accuracy.md
 */
const BEFORE_FRAME = 20;
/** Seslendirme sırasında eşik yükselir (kendi sesini konuşma sanmasın). */
const THRESHOLD_NORMAL = 0.5;
const THRESHOLD_WHILE_PLAYING = 0.6;
/** Araya girme onaylanana kadar çalan sesin düzeyi (ses seviyesine göreli). */
const DUCKED_VOLUME = 0.2;
/** Kapanış animasyonu süresi (katmandaki geçişle aynı). */
const EXIT_MS = 700;
/** Biten sözün sunucu kararı en fazla bu kadar beklenir (yazıya çevirme + konuşmacı kararı). */
const SPEECH_DECISION_MAX_MS = 10_000;

export const DIAGNOSTICS_KEY = "workspace.ses.tani";

function isDiagnoseOpen(): boolean {
  try {
    return window.localStorage.getItem(DIAGNOSTICS_KEY) === "1";
  } catch {
    return false;
  }
}

function pcm16(frame: Float32Array): ArrayBuffer {
  const out = new Int16Array(frame.length);
  for (let i = 0; i < frame.length; i++) {
    const s = Math.max(-1, Math.min(1, frame[i]!));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out.buffer;
}

interface MicVadLike {
  start: () => Promise<void>;
  destroy: () => Promise<void>;
  setOptions: (o: { positiveSpeechThreshold?: number; negativeSpeechThreshold?: number }) => void;
}

/** Son 20 sn içinde uzun bir söz doğrulandı mı (kısa "evet/dur" sözleri için). */
function nearVerified(s: { lastLongVerify: number }): boolean {
  return performance.now() - s.lastLongVerify < NEAR_VERIFY_MS;
}

function merge(frames: Float32Array[]): Float32Array {
  const out = new Float32Array(frames.reduce((n, k) => n + k.length, 0));
  let o = 0;
  for (const k of frames) {
    out.set(k, o);
    o += k.length;
  }
  return out;
}

/** Tamponda çalınacak ses var mı (tahmin: gelen örnek süresi). */
function isPlaying(
  s: { ctx: AudioContext | null; sonraki: number; bufferFull: boolean },
  share = 0,
): boolean {
  // Tahmin (gelen örnek süresi) ya da worklet'in bildirdiği gerçek durum: alt taşma ve ön tampon
  // çalmayı tahminden uzatabilir; erken "bitti" sanmak sesi kapanışta keser, eşiği erken düşürür.
  return s.ctx !== null && (s.bufferFull || s.sonraki > s.ctx.currentTime + share);
}

let prewarmPromise: Promise<void> | null = null;

/**
 * Sesli mod açılışındaki ~0,3 sn donmanın kaynağı ilk onnx wasm derlemesi ve model oturumu. Sayfa
 * boştayken bir kez VAD'ın wasm'ını ve modelini hazırlar (MicVAD aynı ort örneğini kullanır); ses
 * doğrulama açıksa konuşmacı modeli de önbelleğe girer.
 */
function prewarm(): Promise<void> {
  prewarmPromise ??= (async () => {
    const [ort] = await Promise.all([import("onnxruntime-web/wasm"), import("@ricky0123/vad-web")]);
    ort.env.wasm.wasmPaths = ASSET;
    const session = await ort.InferenceSession.create(`${ASSET}silero_vad_v5.onnx`);
    await session.release();
    if (readRecord()?.acik) await speakerModel();
  })().catch(() => {
    // Isıtma yalnız hızlandırır; hata olursa açılış eski yoldan yükler.
  });
  return prewarmPromise;
}

/** Sayfa açıldıktan bir süre sonra, tarayıcı boştayken ön ısıtmayı başlatır. */
function usePrewarm(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let idle: number | undefined;
    const delay = window.setTimeout(() => {
      idle = window.requestIdleCallback?.(() => void prewarm(), { timeout: 5000 });
    }, 3000);
    return () => {
      window.clearTimeout(delay);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [active]);
}

/**
 * `etkin`: sesli mod girişleri açık mı (kurulum `ozellikler.sesliMod`). Kapalıyken kısayol,
 * `?konusma=1` ve ön ısıtma çalışmaz; kod ve oturum yönetimi yerinde kalır.
 */
export function useSpeechMode(port: number, active = true): SpeechMode {
  usePrewarm(active);
  const [status, setStatus] = useState<SpeechStatus>("kapali");
  const [word, setWord] = useState("");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [credit, setCredit] = useState<VoiceCredit | null>(null);
  const [delay, setDelay] = useState<number | null>(null);
  const [closing, setClosing] = useState(false);
  const [analysis, setAnalysis] = useState<{ giris: AnalyserNode; cikis: AnalyserNode } | null>(
    null,
  );
  const [playback, setPlayback] = useState<PlaybackSetting>(() => {
    try {
      return readPlaybackSetting(window.localStorage.getItem(PLAYBACK_KEY));
    } catch {
      return readPlaybackSetting(null);
    }
  });
  const playbackRef = useRef(playback);
  const [silenceMs, setSilenceMs] = useState(() => {
    try {
      return readSilenceDuration(window.localStorage.getItem(SILENCE_KEY));
    } catch {
      return readSilenceDuration(null);
    }
  });
  const silenceMsRef = useRef(silenceMs);
  const [followUpMs, setFollowUpMs] = useState(() => {
    try {
      return readFollowUpDuration(window.localStorage.getItem(FOLLOW_UP_KEY));
    } catch {
      return readFollowUpDuration(null);
    }
  });
  const followUpMsRef = useRef(followUpMs);
  const [lastSimilarity, setLastSimilarity] = useState<number | null>(null);

  const r = useRef<{
    ws: WebSocket | null;
    vad: MicVadLike | null;
    ctx: AudioContext | null;
    stream: MediaStream | null;
    /** Çıkış zinciri: halka tamponu (worklet), yankı kısması, çözümleyici. */
    chain: PlaybackChain | null;
    /** Tahmini çalma bitişi (ctx zamanı); tampondaki ses bitene kadar "konuşuyor". */
    sonraki: number;
    /** Worklet'te çalınacak ses var (worklet bildirir). */
    bufferFull: boolean;
    /** Mikrofon seviye normalizasyonu (worklet). */
    seviye: AudioWorkletNode | null;
    tur: number;
    sending: boolean;
    /** Tur sürerken konuşma algılandı; ses kısıldı, araya girme henüz onaylanmadı. */
    candidate: boolean;
    /** Bu turda seslendirilen metin (yankı denetimi). */
    spoken: string;
    ring: ArrayBuffer[];
    /** Konuşmacı doğrulama bu oturumda açık (tanıtılmış ses var). */
    validation: boolean;
    /** Söz sürerken gelen kareler (araya girmeden önce konuşmacı denetimi için). */
    utteranceFrames: Float32Array[];
    /** Aday araya girme için konuşmacı denetimi sürüyor / yapıldı. */
    candidateAudit: boolean;
    /** Kararlar sunucuya sözlerle aynı sırada gider. */
    decisionChain: Promise<void>;
    /** Son uzun (≥ 0,8 sn) doğrulanmış sözün zamanı (performance.now); kısa sözlerde eşik gevşer. */
    lastLongVerify: number;
    utteranceEnd: number | null;
    serverStatus: VoiceStatus;
    acik: boolean;
    endTimer: number | null;
    /** Son konuşmadan süre geçince modu kapatır (silence.ts). */
    silence: SilenceCounter | null;
    /** Söz bitti, sunucunun kararı (yazıya/yok sayıldı/tur) bekleniyor: sayaç işlemez. */
    utterancePending: number | null;
    shutdownTimer: number | null;
    /** Son ses çalınınca kapanılacak (koordinatör konuşmayı bitirdi). */
    shutdownWaiting: boolean;
    /** Sesi kapanma sayacını yenilemeyen bildirim turu (yenileme tavanı aşıldı). */
    cannotRefreshType: number | null;
    /** Biten bölüt hemen gönderilmez; devamı beklenir (speech-end.ts). */
    waiter: SpeechEndWaiter | null;
    /** Bu söz bölüt sonunda bekletilir (tur sürmüyordu; tur sürerken söz hemen gider). */
    isHeld: boolean;
    /** Bu sözün son kısmi yazısı (yarım/tamam kararı). */
    lastPartial: string;
  }>({
    ws: null,
    vad: null,
    ctx: null,
    stream: null,
    chain: null,
    sonraki: 0,
    bufferFull: false,
    seviye: null,
    tur: 0,
    sending: false,
    candidate: false,
    spoken: "",
    ring: [],
    validation: false,
    utteranceFrames: [],
    candidateAudit: false,
    decisionChain: Promise.resolve(),
    lastLongVerify: -Infinity,
    utteranceEnd: null,
    serverStatus: "dinliyor",
    acik: false,
    endTimer: null,
    silence: null,
    utterancePending: null,
    shutdownTimer: null,
    shutdownWaiting: false,
    cannotRefreshType: null,
    waiter: null,
    isHeld: false,
    lastPartial: "",
  });

  const submit = useCallback((m: VoiceClientMessage) => {
    const ws = r.current.ws;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
  }, []);

  /** Zamanlayıcıdan kendini yeniden çağırmak için. */
  const updateRef = useRef<() => void>(() => {});
  const softCloseRef = useRef<() => void>(() => {});
  /** Çalan ses bitince gösterilen durum sunucununkine döner. */
  const updateStatus = useCallback(() => {
    const s = r.current;
    if (!s.acik) return;
    const playing = isPlaying(s, 0.02);
    // Seslendirme çalarken mikrofon kazancı yükselmez (yankı büyütülmesin).
    s.seviye?.port.postMessage({ t: "dondur", acik: playing });
    setStatus(playing ? "konusuyor" : s.serverStatus);
    s.vad?.setOptions({
      positiveSpeechThreshold: playing ? THRESHOLD_WHILE_PLAYING : THRESHOLD_NORMAL,
      negativeSpeechThreshold: (playing ? THRESHOLD_WHILE_PLAYING : THRESHOLD_NORMAL) - 0.15,
    });
    // Kapanma sayacı yalnızca boşta dinlerken işler; yalnız asistanın sesi süreyi yeniler (tavanı
    // aşan sesli bildirim hariç).
    s.silence?.update(
      silenceActive({
        playing,
        serverStatus: s.serverStatus,
        konusuyor: s.sending,
        utterancePending: s.utterancePending !== null,
      }),
      playing && s.cannotRefreshType !== s.tur,
    );
    if (!playing && s.shutdownWaiting) softCloseRef.current();
    if (s.endTimer !== null) window.clearTimeout(s.endTimer);
    // Tahmin bitince yeniden bakılır; worklet boşalınca da ayrıca çağrılır.
    const remaining = s.ctx ? (s.sonraki - s.ctx.currentTime) * 1000 : 0;
    s.endTimer =
      playing && remaining > 0
        ? window.setTimeout(() => updateRef.current(), remaining + 30)
        : null;
  }, []);

  useEffect(() => {
    updateRef.current = updateStatus;
  }, [updateStatus]);

  const stopVoice = useCallback(() => {
    const s = r.current;
    // Worklet kısa bir sönümle keser (ani kesme tık yapar).
    s.chain?.ring.port.postMessage({ t: "temizle" });
    s.sonraki = 0;
    s.tur = -1;
  }, []);

  /** Aday araya girmeyi bırakır: ses eski düzeyine döner. */
  const releaseCandidate = useCallback(() => {
    const s = r.current;
    if (!s.candidate) return;
    s.candidate = false;
    if (s.chain && s.ctx) s.chain.compression.gain.setTargetAtTime(1, s.ctx.currentTime, 0.05);
  }, []);

  /** Araya girme onaylandı: çalan ses kesilir; `kes` ise sunucuya da bildirilir. */
  const confirmBargeIn = useCallback(
    (cut = true) => {
      const s = r.current;
      s.candidate = false;
      stopVoice();
      // Kısma, worklet'teki sönüm (8 ms) bittikten sonra kalkar.
      if (s.chain && s.ctx)
        s.chain.compression.gain.setTargetAtTime(1, s.ctx.currentTime + 0.012, 0.005);
      if (cut) submit({ t: "kes" });
      setAnswer("");
      s.spoken = "";
      updateStatus();
    },
    [stopVoice, submit, updateStatus],
  );

  const play = useCallback(
    (data: ArrayBuffer) => {
      const s = r.current;
      if (!s.ctx || !s.chain || data.byteLength < 6) return;
      const type = new DataView(data).getUint32(0, true);
      if (type !== s.tur) return;
      // Başlık 4 bayt; örnekler kopyalanıp worklet'e aktarılır (tek akış, parça sınırı yok).
      const example = new Int16Array(data.slice(4, 4 + ((data.byteLength - 4) & ~1)));
      s.chain.ring.port.postMessage({ t: "pcm", veri: example }, [example.buffer]);
      const start = Math.max(s.ctx.currentTime + PRE_BUFFER_SECONDS, s.sonraki);
      s.sonraki = start + example.length / VOICE_EXIT_SAMPLING;
      if (s.utteranceEnd !== null) {
        const ms = performance.now() + (start - s.ctx.currentTime) * 1000 - s.utteranceEnd;
        s.utteranceEnd = null;
        setDelay(Math.round(ms));
        submit({ t: "olcum", ilkSesMs: ms });
      }
      updateStatus();
    },
    [updateStatus, submit],
  );

  const close = useCallback(() => {
    const s = r.current;
    s.acik = false;
    stopVoice();
    for (const z of [s.endTimer, s.shutdownTimer, s.utterancePending]) {
      if (z !== null) window.clearTimeout(z);
    }
    s.endTimer = s.shutdownTimer = s.utterancePending = null;
    s.silence?.durdur();
    s.silence = null;
    s.waiter?.clear();
    s.waiter = null;
    s.shutdownWaiting = false;
    setClosing(false);
    void s.vad?.destroy().catch(() => {});
    s.vad = null;
    for (const t of s.stream?.getTracks() ?? []) t.stop();
    s.stream = null;
    s.ws?.close();
    s.ws = null;
    void s.ctx?.close().catch(() => {});
    s.ctx = null;
    s.chain = null;
    s.bufferFull = false;
    s.seviye = null;
    s.sending = false;
    setAnalysis(null);
    setStatus("kapali");
  }, [stopVoice]);

  /** Kapanış animasyonundan sonra kapatır; ses çalıyorsa önce bitmesi beklenir. */
  const softClose = useCallback(() => {
    const s = r.current;
    if (!s.acik || s.shutdownTimer !== null) return;
    if (isPlaying(s, 0.02)) {
      s.shutdownWaiting = true;
      return;
    }
    setClosing(true);
    s.shutdownTimer = window.setTimeout(close, EXIT_MS);
  }, [close]);

  useEffect(() => {
    softCloseRef.current = softClose;
  }, [softClose]);

  const fromServer = useCallback(
    (m: VoiceServerMessage) => {
      const s = r.current;
      // Biten söz için sunucu kararını verdi (durum, kabul ya da yok sayma).
      if (
        (m.t === "durum" || m.t === "soz" || m.t === "yoksayildi") &&
        s.utterancePending !== null
      ) {
        window.clearTimeout(s.utterancePending);
        s.utterancePending = null;
      }
      switch (m.t) {
        case "hazir":
          if (m.kredi) setCredit(m.kredi);
          if (!m.etkin) {
            setError(voiceText.hata.noService);
            close();
          }
          return;
        case "kredi":
          setCredit(m.kredi);
          return;
        case "durum":
          s.serverStatus = m.durum;
          updateStatus();
          return;
        case "kismi":
          s.lastPartial = m.metin;
          // Tur sürerken: söz yeterince uzun ve yankı değilse araya girme onaylanır. Doğrulama
          // açıksa önce konuşmacıya bakılır (telefondaki müzik ya da video sesi kesmesin).
          if (s.candidate) {
            if (!isInterrupting(m.metin, s.spoken)) return;
            const record = s.validation ? readRecord() : null;
            if (record) {
              if (s.candidateAudit) return;
              s.candidateAudit = true;
              const voice = merge(s.utteranceFrames);
              void verify(voice, record, nearVerified(s))
                .catch((): SpeakerDecision => ({ uygun: false, benzerlik: null }))
                .then((k) => {
                  if (!s.candidate) return;
                  if (k.uygun) {
                    confirmBargeIn();
                    setWord(m.metin);
                  } else if (k.benzerlik === null)
                    s.candidateAudit = false; // kısa: sonra yeniden
                  else releaseCandidate();
                });
              return;
            }
            confirmBargeIn();
          }
          setWord(m.metin);
          return;
        case "yoksayildi":
          // Konuşmacı doğrulanmadı (söz koordinatöre gitmedi) ya da koordinatör sözün kendine
          // yönelik olmadığına karar verdi (sessiz cevap): ekranda söz kalmaz, ses çalmaz.
          setWord("");
          releaseCandidate();
          return;
        case "soz":
          // Sunucu sözü kabul etti (yeni tur): tamponda çalan eski ses de kesilir, yoksa yeni cevap
          // onun arkasına sıraya girer.
          if (m.metin && (s.candidate || isPlaying(s))) confirmBargeIn(false);
          setWord(m.metin);
          if (m.metin) {
            setAnswer("");
            s.spoken = "";
          }
          return;
        case "cevap":
          s.spoken += ` ${m.metin}`;
          setAnswer((c) => (c ? `${c} ${m.metin}` : m.metin));
          return;
        case "ses_bas":
          s.tur = m.tur;
          return;
        case "bildirim":
          // Sesli bildirim (söz yok): ekranda önceki söz ve cevap kalmaz, altyazı bildirimin olur.
          setWord("");
          setAnswer("");
          s.spoken = "";
          s.cannotRefreshType = m.yenile ? null : m.tur;
          return;
        case "ses_bitti":
          // Tur sesi bitti: tampon ön tampon eşiğinin altında kalsa da sonuna kadar çalınır.
          if (m.tur === s.tur) s.chain?.ring.port.postMessage({ t: "son" });
          return;
        case "kapat":
          if (m.neden === "bitti") {
            s.shutdownWaiting = true;
            updateStatus();
          } else softClose();
          return;
        case "hata":
          setError(m.mesaj);
          close();
          return;
      }
    },
    [updateStatus, close, softClose, confirmBargeIn, releaseCandidate],
  );

  const openUp = useCallback(async () => {
    const s = r.current;
    if (s.acik) return;
    s.acik = true;
    setError(null);
    setWord("");
    setAnswer("");
    setStatus("hazirlaniyor");
    try {
      const ctx = new AudioContext();
      s.ctx = ctx;
      const chain = await setupPlaybackChain(
        ctx,
        VOICE_EXIT_SAMPLING,
        ctx.destination,
        playbackRef.current,
      );
      if (!s.acik || s.ctx !== ctx) return;
      s.chain = chain;
      s.bufferFull = false;
      chain.ring.port.onmessage = (e: MessageEvent<{ t: string; dolu?: boolean }>) => {
        if (e.data.t !== "dolu" || r.current.chain !== chain) return;
        s.bufferFull = !!e.data.dolu;
        if (!s.bufferFull) updateRef.current();
      };
      const exitAnalysis = chain.analysis;

      const ws = new WebSocket(
        wsAddress(
          window.location,
          port,
          withProjectPath(
            VOICE_WS_PATH,
            projectRef.current === undefined ? readLastProject() : projectRef.current,
          ),
        ),
      );
      ws.binaryType = "arraybuffer";
      // Tanı modu (ayar penceresi): açıksa sunucu bu oturumdaki sözleri yerelde kaydeder.
      ws.addEventListener("open", () =>
        ws.send(JSON.stringify({ t: "tani", acik: isDiagnoseOpen() })),
      );
      // Konuşmacı doğrulama: sesini tanıttıysa her söz için karar gider; model önden yüklenir.
      const record = readRecord();
      s.validation = !!record?.acik;
      if (s.validation) {
        ws.addEventListener("open", () =>
          ws.send(JSON.stringify({ t: "dogrulama", acik: true } satisfies VoiceClientMessage)),
        );
        speakerModel().catch((e: Error) => {
          if (r.current.ws !== ws) return;
          s.validation = false;
          submit({ t: "dogrulama", acik: false });
          setError(voiceText.hata.verifyModel(e.message));
        });
      }
      s.ws = ws;
      ws.onmessage = (e) => {
        if (typeof e.data === "string") {
          try {
            fromServer(JSON.parse(e.data) as VoiceServerMessage);
          } catch {
            // bozuk çerçeve
          }
        } else play(e.data as ArrayBuffer);
      };
      ws.onclose = () => {
        if (r.current.ws === ws && r.current.acik) {
          setError(voiceText.hata.connectionLost);
          close();
        }
      };

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!s.acik) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      s.stream = stream;
      // Seviye normalizasyonu: kısık konuşma VAD'a, STT'ye ve doğrulamaya eşit düzeyde gider.
      const level = await setupMicrophoneLevel(ctx);
      if (!s.acik || s.ctx !== ctx) return;
      s.seviye = level;
      const normal = ctx.createMediaStreamDestination();
      ctx.createMediaStreamSource(stream).connect(level).connect(normal);
      const entryAnalysis = ctx.createAnalyser();
      entryAnalysis.fftSize = 256;
      level.connect(entryAnalysis);
      setAnalysis({ giris: entryAnalysis, cikis: exitAnalysis });

      /** Söz bitti: sunucuya bildirilir, konuşmacı kararı yazıya çevirmeyle paralel hesaplanır. */
      const finishUtterance = (voice: Float32Array) => {
        submit({ t: "bitti" });
        // Sunucunun kararı gelene dek sayaç işlemez (süre dolmuşsa söz kaybolmasın).
        if (s.utterancePending !== null) window.clearTimeout(s.utterancePending);
        s.utterancePending = window.setTimeout(() => {
          s.utterancePending = null;
          updateRef.current();
        }, SPEECH_DECISION_MAX_MS);
        updateStatus();
        // Konuşmacı kararı yazıya çevirmeyle paralel hesaplanır; sunucu ikisini birlikte bekler.
        // Tanıtma oturum sırasında silindiyse/kapatıldıysa söz kabul edilir.
        if (s.validation) {
          const record = readRecord();
          s.decisionChain = s.decisionChain.then(async () => {
            const k: SpeakerDecision = record?.acik
              ? await verify(voice, record, nearVerified(s))
                  .then((d) => {
                    if (d.uygun && d.long) s.lastLongVerify = performance.now();
                    return { uygun: d.uygun, benzerlik: d.benzerlik };
                  })
                  .catch(() => ({ uygun: false, benzerlik: null }))
              : { uygun: true, benzerlik: null };
            submit({ t: "konusmaci", uygun: k.uygun, benzerlik: k.benzerlik });
            setLastSimilarity(k.benzerlik);
          });
        }
      };
      s.waiter = new SpeechEndWaiter(
        () => s.lastPartial,
        (voices) => {
          if (!s.acik) return;
          finishUtterance(merge(voices));
        },
      );

      const { MicVAD } = await import("@ricky0123/vad-web");
      const vad = await MicVAD.new({
        model: "v5",
        baseAssetPath: ASSET,
        onnxWASMBasePath: ASSET,
        getStream: async () => normal.stream,
        pauseStream: async () => {},
        resumeStream: async () => normal.stream,
        positiveSpeechThreshold: THRESHOLD_NORMAL,
        negativeSpeechThreshold: THRESHOLD_NORMAL - 0.15,
        // Kısa duraklamada (~0,5 sn) söz bölünmesin.
        redemptionMs: SEGMENT_END_MS,
        preSpeechPadMs: 300,
        minSpeechMs: 250,
        onFrameProcessed: (_p, frame) => {
          const pcm = pcm16(frame);
          if (s.sending) {
            s.ws?.send(pcm);
            if (s.validation && s.utteranceFrames.length < (16_000 * 5) / frame.length)
              s.utteranceFrames.push(frame.slice());
          } else {
            s.ring.push(pcm);
            if (s.ring.length > BEFORE_FRAME) s.ring.shift();
          }
        },
        onSpeechStart: () => {
          const whileRunning =
            isPlaying(s) || s.serverStatus === "dusunuyor" || s.serverStatus === "konusuyor";
          // Takip penceresi: tur sürüyorsa ya da son konuşmadan bu yana pencere geçmediyse içinde.
          const win = whileRunning || (s.silence?.windowInside(followUpMsRef.current) ?? true);
          s.silence?.durdur();
          s.sending = true;
          s.utteranceFrames = [];
          s.candidateAudit = false;
          // Bekleyen sözün devamı: sunucudaki söz sürer, yeni bölüt ona eklenir.
          if (!s.waiter?.basladi()) {
            s.isHeld = !whileRunning;
            s.lastPartial = "";
            submit({ t: "basla", pencere: win });
            if (!whileRunning) setWord("");
          }
          for (const pcm of s.ring.splice(0)) s.ws?.send(pcm);
        },
        onSpeechRealStart: () => {
          // Tur sürerken konuşma: hemen kesilmez (kulaklıksızken kendi sesimiz olabilir). Ses kısılır,
          // ara yazı araya girme gibi görünürse ya da sunucu sözü kabul ederse kesilir.
          if (isPlaying(s) || s.serverStatus === "dusunuyor" || s.serverStatus === "konusuyor") {
            s.candidate = true;
            if (s.chain && s.ctx)
              s.chain.compression.gain.setTargetAtTime(DUCKED_VOLUME, s.ctx.currentTime, 0.03);
          }
        },
        onVADMisfire: () => {
          s.sending = false;
          releaseCandidate();
          // Sürdürülen sözde kısa ses: söz iptal edilmez, önceki bölütlerle bitirilir.
          if (s.waiter?.falseAlarm()) {
            updateStatus();
            return;
          }
          submit({ t: "iptal" });
          // Yanlış alarm: sessizlik sayacı yeniden başlar.
          updateStatus();
        },
        onSpeechEnd: (voice: Float32Array) => {
          s.sending = false;
          s.utteranceFrames = [];
          // Onaylanmamış aday: sunucu yankıyı atar; ses eski düzeyine döner.
          releaseCandidate();
          s.utteranceEnd = performance.now();
          if (s.isHeld && s.waiter) {
            s.waiter.segmentDone(voice);
            updateStatus();
          } else finishUtterance(voice);
        },
      });
      if (!s.acik) {
        await vad.destroy();
        return;
      }
      s.vad = vad;
      s.silence = new SilenceCounter(() => softCloseRef.current(), silenceMsRef.current);
      await vad.start();
      s.serverStatus = "dinliyor";
      // Durum ve sessizlik sayacı birlikte başlar.
      updateStatus();
    } catch (err) {
      const e = err as Error;
      setError(
        e.name === "NotAllowedError"
          ? voiceText.hata.noPermission
          : e.name === "NotFoundError"
            ? voiceText.hata.noMicrophone
            : voiceText.hata.openFailed(e.message),
      );
      close();
    }
  }, [port, fromServer, play, close, submit, updateStatus, releaseCandidate]);

  const change = useCallback(() => {
    if (r.current.acik) close();
    else void openUp();
  }, [openUp, close]);

  // Kısayol: Ctrl+Shift+Boşluk konuşma modunu açar/kapar; Esc kapatır.
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === "Space") {
        e.preventDefault();
        change();
      } else if (e.key === "Escape" && r.current.acik) {
        close();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [change, close, active]);

  // ?konusma=1 ile açık gelir (masaüstü kısayolu, bağlantı).
  useEffect(() => {
    if (!active) return;
    if (new URLSearchParams(window.location.search).get("konusma") === "1") {
      const t = window.setTimeout(() => void openUp(), 0);
      return () => window.clearTimeout(t);
    }
  }, [openUp, active]);

  useEffect(() => () => close(), [close]);

  const changePlayback = useCallback((newValue: Partial<PlaybackSetting>) => {
    setPlayback((a) => {
      const c = { ...a, ...newValue };
      try {
        window.localStorage.setItem(PLAYBACK_KEY, JSON.stringify(c));
      } catch {
        // depolama kapalı
      }
      return c;
    });
  }, []);

  const changeSilence = useCallback((seconds: number) => {
    try {
      window.localStorage.setItem(SILENCE_KEY, String(seconds));
    } catch {
      // depolama kapalı
    }
    setSilenceMs(readSilenceDuration(String(seconds)));
  }, []);

  const changeFollowUp = useCallback((seconds: number) => {
    try {
      window.localStorage.setItem(FOLLOW_UP_KEY, String(seconds));
    } catch {
      // depolama kapalı
    }
    setFollowUpMs(readFollowUpDuration(String(seconds)));
  }, []);

  useEffect(() => {
    followUpMsRef.current = followUpMs;
  }, [followUpMs]);

  useEffect(() => {
    silenceMsRef.current = silenceMs;
    r.current.silence?.setDuration(silenceMs);
  }, [silenceMs]);

  // Proje değişince açık ses oturumu kapanıp o projenin oturumuna (/ses?proje=<slug>) yeniden açılır.
  // Sohbet ekranı henüz açılmadıysa (undefined) son konuşulan proje kullanılır (lib/son-proje.ts).
  const projectRef = useRef<string | null | undefined>(undefined);
  const setProject = useCallback(
    (project: string | null) => {
      if (projectRef.current === project) return;
      projectRef.current = project;
      if (r.current.acik) {
        close();
        void openUp();
      }
    },
    [openUp, close],
  );

  // Ayar değişince açık zincire hemen uygulanır.
  useEffect(() => {
    playbackRef.current = playback;
    r.current.chain?.apply(playback);
  }, [playback]);

  return {
    durum: status,
    soz: word,
    cevap: answer,
    hata: error,
    kredi: credit,
    delay,
    entryAnalysis: analysis?.giris ?? null,
    exitAnalysis: analysis?.cikis ?? null,
    ac: () => void openUp(),
    kapat: close,
    change,
    closeError: () => setError(null),
    closing,
    playback,
    changePlayback,
    silenceSeconds: silenceMs / 1000,
    changeSilence,
    followUpSeconds: followUpMs / 1000,
    changeFollowUp,
    lastSimilarity,
    setProject,
  };
}
