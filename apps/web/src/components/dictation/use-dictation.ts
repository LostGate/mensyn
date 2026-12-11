"use client";

// Dikte: mikrofon → 16 kHz PCM16 → /ses?kip=dikte (koordinatördeki sesli modun Scribe hattı) →
// konuşurken ara metin `onKismi` ile yazma kutusuna canlı akar, kesinleşen metin `onMetin` ile yerleşir;
// kendiliğinden gönderilmez (kayıt sırasında Enter: bitir + gönder, sohbet kutusunda). Tıkla-konuş ve
// Ctrl+Shift+Boşluk (basılı tut-konuş ya da kısa basış); Esc kaydı bitirir. Türkçe (sunucu tarafı).
import { useCallback, useEffect, useRef, useState } from "react";
import {
  dictationPath,
  wsAddress,
  type DictationClientMessage,
  type DictationServerMessage,
  type VoiceErrorType,
} from "@workspace/shared";
import { dictationTexts as t } from "@/lib/strings";
import { setupMicrophoneLevel } from "../voice/microphone-level";
import { PressHoldDecision, isDictationShortcut } from "./shortcut";

export type DictationStatus = "bos" | "hazirlaniyor" | "kayit" | "cevriliyor";

export interface Dictation {
  durum: DictationStatus;
  /** Kaydın başladığı an (performance.now); kayıtta değilse null. */
  baslangic: number | null;
  /** Mikrofon seviyesi (gösterge için); kayıtta değilse null. */
  analysis: AnalyserNode | null;
  hata: string | null;
  start: () => void;
  finish: () => void;
  iptal: () => void;
  change: () => void;
}

/** Tek kaydın üst sınırı: unutulan açık mikrofon kendiliğinden biter (metin yine yazılır). */
const MAX_RECORD_MS = 5 * 60_000;
/** Bitirince son hecelerin kırpılmaması için kayıt bu kadar daha sürer. */
const QUEUE_MS = 180;
/** Sonuç bu sürede gelmezse hata (sunucu Scribe'ı 8 sn bekler). */
const RESULT_WAITING_MS = 12_000;
const ERROR_DURATION_MS = 7000;

/** Worklet: girişi 16 kHz'e indirir (kutu süzgeci), PCM16 olarak ~100 ms'lik parçalarla yollar. */
const DICTATION_WORKLET = `class DikteYakala extends AudioWorkletProcessor {
  constructor() {
    super();
    this.adim = Math.max(1, sampleRate / 16000);
    this.faz = 0; this.top = 0; this.say = 0;
    this.tampon = new Int16Array(1600); this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data === "bosalt") { this.gonder(); this.port.postMessage({ son: true }); }
    };
  }
  gonder() {
    if (!this.n) return;
    const b = this.tampon.slice(0, this.n).buffer;
    this.n = 0;
    this.port.postMessage({ pcm: b }, [b]);
  }
  process(girdi) {
    const g = girdi[0] && girdi[0][0];
    if (!g) return true;
    for (let i = 0; i < g.length; i++) {
      this.top += g[i]; this.say++; this.faz += 1;
      if (this.faz >= this.adim) {
        this.faz -= this.adim;
        let v = this.top / this.say; this.top = 0; this.say = 0;
        v = v > 1 ? 1 : v < -1 ? -1 : v;
        this.tampon[this.n++] = v < 0 ? v * 32768 : v * 32767;
        if (this.n === this.tampon.length) this.gonder();
      }
    }
    return true;
  }
}
registerProcessor("dikte-yakala", DikteYakala);
`;

async function setupCapturer(ctx: AudioContext): Promise<AudioWorkletNode> {
  const url = URL.createObjectURL(new Blob([DICTATION_WORKLET], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  return new AudioWorkletNode(ctx, "dikte-yakala", { numberOfOutputs: 1, outputChannelCount: [1] });
}

function microphoneError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError")
    return t.noPermission;
  if (
    name === "NotFoundError" ||
    name === "OverconstrainedError" ||
    name === "DevicesNotFoundError"
  )
    return t.noMicrophone;
  if (name === "NotReadableError" || name === "AbortError") return t.microphoneBusy;
  return t.noMicrophone;
}

function serviceError(type: VoiceErrorType): string {
  if (type === "anahtar") return t.noService;
  if (type === "kredi") return t.creditExhausted;
  return t.unreachable;
}

interface Session {
  ws: WebSocket | null;
  /** ws açılana dek bekleyen çerçeveler (önce "basla"). */
  kuyruk: (string | ArrayBuffer)[];
  ctx: AudioContext | null;
  stream: MediaStream | null;
  capture: AudioWorkletNode | null;
  zaman: number[];
  bitti: boolean;
  /** Kutuya ara metin yazıldı mı (kesin metin boş gelirse o metin kalır, hata gösterilmez). */
  hasPartial: boolean;
}

function send(o: Session, data: string | ArrayBuffer): void {
  if (o.ws?.readyState === WebSocket.OPEN) o.ws.send(data);
  else o.kuyruk.push(data);
}

function submit(o: Session, m: DictationClientMessage): void {
  send(o, JSON.stringify(m));
}

export function useDictation({
  port,
  etkin: active,
  onText,
  onPartial,
  onLast,
}: {
  port: number;
  /** Kapalıyken (sesli mod girişleri açık) kısayol dinlenmez. */
  etkin: boolean;
  /** Kesinleşen (birikimli) metin. */
  onText: (text: string) => void;
  /** Konuşurken ara metin (birikimli; sonraki ara sonuç ya da kesin metin bunun yerine geçer). */
  onPartial?: (text: string) => void;
  /** Oturum bittiğinde (metin geldi, hata, iptal); kesin metinden sonra çağrılır. */
  onLast?: () => void;
}): Dictation {
  const [status, setStatus] = useState<DictationStatus>("bos");
  const [startTime, setStartTime] = useState<number | null>(null);
  const [analysis, setAnalysis] = useState<AnalyserNode | null>(null);
  const [error, setErrorStatus] = useState<string | null>(null);
  const session = useRef<Session | null>(null);
  const statusRef = useRef<DictationStatus>("bos");
  /** Zamanlayıcı ve kısayoldan güncel `bitir` (baslat'tan önce tanımlanır). */
  const finishRef = useRef<() => void>(() => {});
  const onTextRef = useRef(onText);
  const onPartialRef = useRef(onPartial);
  const onLastRef = useRef(onLast);
  useEffect(() => {
    onTextRef.current = onText;
    onPartialRef.current = onPartial;
    onLastRef.current = onLast;
  });

  const applyStatus = useCallback((d: DictationStatus) => {
    statusRef.current = d;
    setStatus(d);
  }, []);

  // Hata birkaç saniye görünür, sonra kendiliğinden kalkar.
  useEffect(() => {
    if (!error) return;
    const z = window.setTimeout(() => setErrorStatus(null), ERROR_DURATION_MS);
    return () => window.clearTimeout(z);
  }, [error]);

  /** Mikrofonu ve ses grafiğini bırakır (ws'ye dokunmaz). */
  const closeMicrophone = useCallback((o: Session) => {
    for (const z of o.zaman.splice(0)) window.clearTimeout(z);
    if (o.capture) o.capture.port.onmessage = null;
    for (const tr of o.stream?.getTracks() ?? []) tr.stop();
    o.stream = null;
    void o.ctx?.close().catch(() => {});
    o.ctx = null;
    o.capture = null;
    setAnalysis(null);
    setStartTime(null);
  }, []);

  /** Oturumu tamamen kapatır; `hataMetni` varsa gösterir. */
  const end = useCallback(
    (o: Session, errorText?: string) => {
      if (o.bitti) return;
      o.bitti = true;
      closeMicrophone(o);
      const ws = o.ws;
      o.ws = null;
      if (ws) {
        ws.onmessage = ws.onclose = ws.onerror = ws.onopen = null;
        try {
          ws.close();
        } catch {
          // zaten kapanıyor
        }
      }
      if (session.current === o) {
        session.current = null;
        applyStatus("bos");
      }
      if (errorText) setErrorStatus(errorText);
      onLastRef.current?.();
    },
    [closeMicrophone, applyStatus],
  );

  const start = useCallback(() => {
    if (session.current) return;
    setErrorStatus(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") {
      setErrorStatus(window.isSecureContext === false ? t.unsafe : t.noMicrophone);
      return;
    }
    const o: Session = {
      ws: null,
      kuyruk: [],
      ctx: null,
      stream: null,
      capture: null,
      zaman: [],
      bitti: false,
      hasPartial: false,
    };
    session.current = o;
    applyStatus("hazirlaniyor");
    // Ses bağlamı tıklama anında kurulur (iPhone Safari kullanıcı hareketi ister).
    const ctx = new AudioContext();
    o.ctx = ctx;
    void ctx.resume().catch(() => {});

    const ws = new WebSocket(wsAddress(window.location, port, dictationPath()));
    ws.binaryType = "arraybuffer";
    o.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: "basla" } satisfies DictationClientMessage));
      for (const v of o.kuyruk.splice(0)) ws.send(v);
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      let m: DictationServerMessage;
      try {
        m = JSON.parse(e.data) as DictationServerMessage;
      } catch {
        return;
      }
      if (m.t === "hazir" && !m.etkin) end(o, t.noService);
      else if (m.t === "hata") end(o, serviceError(m.tur));
      else if (m.t === "kismi") {
        if (o.bitti || !m.metin.trim()) return;
        o.hasPartial = true;
        onPartialRef.current?.(m.metin);
      } else if (m.t === "metin") {
        const text = m.metin.trim();
        if (text) onTextRef.current(text);
        end(o, text || o.hasPartial ? undefined : t.notUnderstood);
      }
    };
    ws.onclose = () => end(o, t.unreachable);

    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (o.bitti || !o.ctx) {
          for (const tr of stream.getTracks()) tr.stop();
          return;
        }
        o.stream = stream;
        // Sesli moddaki seviye normalizasyonu: kısık konuşma da Scribe'a hedef düzeyde gider.
        const level = await setupMicrophoneLevel(ctx);
        const capture = await setupCapturer(ctx);
        if (o.bitti) return;
        o.capture = capture;
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(level);
        level.connect(capture);
        level.connect(an);
        // Çıkış sessiz; düğüm yalnız işlensin diye hedefe bağlı.
        capture.connect(ctx.destination);
        capture.port.onmessage = (e: MessageEvent<{ pcm?: ArrayBuffer }>) => {
          if (e.data.pcm && !o.bitti) send(o, e.data.pcm);
        };
        setAnalysis(an);
        setStartTime(performance.now());
        applyStatus("kayit");
        o.zaman.push(window.setTimeout(() => finishRef.current(), MAX_RECORD_MS));
      } catch (e) {
        end(o, o.stream ? t.unreachable : microphoneError(e));
      }
    })();
  }, [port, applyStatus, end]);

  const cancel = useCallback(() => {
    const o = session.current;
    if (!o) return;
    if (o.ws?.readyState === WebSocket.OPEN) submit(o, { t: "iptal" });
    end(o);
  }, [end]);

  const finish = useCallback(() => {
    const o = session.current;
    if (!o) return;
    // İzin penceresi açıkken bitirmek: henüz ses yok, iptal.
    if (statusRef.current === "hazirlaniyor") return cancel();
    if (statusRef.current !== "kayit") return;
    applyStatus("cevriliyor");
    for (const z of o.zaman.splice(0)) window.clearTimeout(z);
    o.zaman.push(
      window.setTimeout(() => {
        const capture = o.capture;
        let gone = false;
        const last = () => {
          if (gone || o.bitti) return;
          gone = true;
          submit(o, { t: "bitti" });
          closeMicrophone(o);
          o.zaman.push(window.setTimeout(() => end(o, t.unreachable), RESULT_WAITING_MS));
        };
        if (capture) {
          capture.port.onmessage = (e: MessageEvent<{ pcm?: ArrayBuffer; son?: boolean }>) => {
            if (e.data.pcm && !o.bitti) send(o, e.data.pcm);
            if (e.data.son) last();
          };
          capture.port.postMessage("bosalt");
          // Worklet cevap vermezse (bağlam askıda) beklemeden bitir.
          o.zaman.push(window.setTimeout(last, 300));
        } else last();
      }, QUEUE_MS),
    );
  }, [applyStatus, cancel, closeMicrophone, end]);
  useEffect(() => {
    finishRef.current = finish;
  });

  const change = useCallback(() => {
    if (statusRef.current === "bos") start();
    else finish();
  }, [start, finish]);

  // Kısayol: Ctrl+Shift+Boşluk (basılı tut ya da kısa bas); kayıttayken Esc bitirir.
  useEffect(() => {
    if (!active) return;
    const decision = new PressHoldDecision();
    const apply = (k: "basla" | "bitir" | null) => {
      if (k === "basla") start();
      else if (k === "bitir") finishRef.current();
    };
    const down = (e: KeyboardEvent) => {
      if (isDictationShortcut(e)) {
        e.preventDefault();
        if (e.repeat) return;
        const isRecording = statusRef.current === "kayit" || statusRef.current === "hazirlaniyor";
        if (statusRef.current === "cevriliyor") return;
        apply(decision.bas(performance.now(), isRecording));
      } else if (e.key === "Escape" && !e.defaultPrevented && statusRef.current !== "bos") {
        e.preventDefault();
        finishRef.current();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space" && decision.tutuluyor) {
        e.preventDefault();
        apply(decision.release(performance.now()));
      }
    };
    const focusGone = () => {
      if (decision.tutuluyor) apply(decision.release(performance.now()));
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", focusGone);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", focusGone);
    };
  }, [active, start]);

  // Sayfadan çıkınca kayıt atılır.
  useEffect(
    () => () => {
      const o = session.current;
      if (o) end(o);
    },
    [end],
  );

  return {
    durum: status,
    baslangic: startTime,
    analysis,
    hata: error,
    start,
    finish,
    iptal: cancel,
    change,
  };
}
