"use client";

// Ses ayarları kutusunda konuşmacı doğrulama: "Sesimi tanıt" (6 cümle okunur, gömmeler bu cihazda
// saklanır), aç/kapa, eşik ve son sözün benzerliği. Tanıtılmışsa sesli mod yalnızca bu sese tepki verir.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { SPEAKER_KEY, DEFAULT_THRESHOLD, type SpeakerRecord } from "@/lib/speaker/verifier";
import { voiceText } from "@/lib/strings-extra";
import { embed, readRecord, writeRecord, speakerModel } from "./speaker";
import type { SpeechMode } from "./use-speech-mode";

const RECORD_WORKLET = `class K extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}
registerProcessor("tanitma-kayit",K);`;

/** Mikrofonu 16 kHz kaydeder; `durdur` kaydedilen sesi verir. */
async function startRecord(): Promise<{ durdur: () => Promise<Float32Array> }> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const ctx = new AudioContext({ sampleRate: 16_000 });
  const url = URL.createObjectURL(new Blob([RECORD_WORKLET], { type: "text/javascript" }));
  await ctx.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const node = new AudioWorkletNode(ctx, "tanitma-kayit");
  const pieces: Float32Array[] = [];
  node.port.onmessage = (e: MessageEvent<Float32Array>) => pieces.push(e.data);
  ctx.createMediaStreamSource(stream).connect(node);
  return {
    durdur: async () => {
      for (const t of stream.getTracks()) t.stop();
      await ctx.close();
      const out = new Float32Array(pieces.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of pieces) {
        out.set(p, o);
        o += p.length;
      }
      return out;
    },
  };
}

type Step =
  | { t: "bosta" }
  | { t: "okuma"; i: number; kayit: boolean; not?: string }
  | { t: "isleniyor"; i: number };

export function SpeakerSettings({ ses: voice }: { ses: SpeechMode }) {
  const [record, setRecord] = useState<SpeakerRecord | null>(() => readRecord());
  const [step, setStep] = useState<Step>({ t: "bosta" });
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<{ durdur: () => Promise<Float32Array> } | null>(null);
  const embeddings = useRef<number[][]>([]);

  useEffect(() => {
    const refresh = () => setRecord(readRecord());
    const repo = (e: StorageEvent) => {
      if (e.key === SPEAKER_KEY) refresh();
    };
    window.addEventListener("konusmaci-kaydi", refresh);
    window.addEventListener("storage", repo);
    return () => {
      window.removeEventListener("konusmaci-kaydi", refresh);
      window.removeEventListener("storage", repo);
      void recorder.current?.durdur();
    };
  }, []);

  const update = (newValue: Partial<SpeakerRecord>) => {
    if (!record) return;
    writeRecord({ ...record, ...newValue });
  };

  const start = () => {
    setError(null);
    embeddings.current = [];
    setStep({ t: "okuma", i: 0, kayit: false });
    // Model önden yüklensin (ilk sefer indirilir).
    speakerModel().catch((e: Error) => setError(voiceText.introduction.modelError(e.message)));
  };

  const save = async (i: number) => {
    try {
      recorder.current = await startRecord();
      setStep({ t: "okuma", i, kayit: true });
    } catch (e) {
      setError(voiceText.introduction.microphoneError((e as Error).message));
      setStep({ t: "bosta" });
    }
  };

  const finish = async (i: number) => {
    const k = recorder.current;
    recorder.current = null;
    if (!k) return;
    setStep({ t: "isleniyor", i });
    try {
      const e = await embed(await k.durdur());
      if (!e) {
        setStep({
          t: "okuma",
          i,
          kayit: false,
          not: voiceText.introduction.shortSilent,
        });
        return;
      }
      embeddings.current.push(Array.from(e, (x) => Math.round(x * 1e5) / 1e5));
      if (i + 1 < voiceText.introduction.sentences.length)
        setStep({ t: "okuma", i: i + 1, kayit: false });
      else {
        writeRecord({
          gommeler: embeddings.current,
          esik: record?.esik ?? DEFAULT_THRESHOLD,
          acik: true,
        });
        setStep({ t: "bosta" });
      }
    } catch (err) {
      setError(voiceText.introduction.voiceError((err as Error).message));
      setStep({ t: "bosta" });
    }
  };

  const cancel = () => {
    void recorder.current?.durdur();
    recorder.current = null;
    setStep({ t: "bosta" });
  };

  if (step.t !== "bosta") {
    const i = step.i;
    const isRecording = step.t === "okuma" && step.kayit;
    return (
      <div className="flex flex-col gap-2 border-t pt-3" aria-live="polite">
        <span className="flex justify-between text-xs">
          <span className="font-medium">{voiceText.introduction.baslik}</span>
          <span className="text-muted-foreground tabular-nums">
            {i + 1}/{voiceText.introduction.sentences.length}
          </span>
        </span>
        <p className="bg-muted rounded-lg px-2.5 py-2 leading-snug">
          “{voiceText.introduction.sentences[i]}”
        </p>
        {step.t === "okuma" && step.not && <p className="text-status-error text-xs">{step.not}</p>}
        {error && <p className="text-status-error text-xs">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={step.t === "isleniyor"}
            onClick={() => void (isRecording ? finish(i) : save(i))}
            className={cn(
              "flex-1 rounded-lg px-2 py-1.5 text-xs font-medium text-white disabled:opacity-60",
              isRecording ? "bg-status-error" : "bg-brand-strong",
            )}
          >
            {step.t === "isleniyor"
              ? voiceText.introduction.isleniyor
              : isRecording
                ? voiceText.introduction.iFinished
                : voiceText.introduction.startReading}
          </button>
          <button
            type="button"
            onClick={cancel}
            className="text-muted-foreground hover:bg-muted rounded-lg px-2 py-1.5 text-xs"
          >
            {voiceText.introduction.giveUp}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={!!record?.acik}
          disabled={!record}
          onChange={(e) => update({ acik: e.target.checked })}
          className="mt-0.5 accent-[var(--ring)]"
        />
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">{voiceText.introduction.onlyMyVoice}</span>
          <span className="text-muted-foreground text-xs leading-relaxed">
            {record
              ? voiceText.introduction.onlyMyVoiceSaved
              : voiceText.introduction.onlyMyVoiceUnsaved}
          </span>
        </span>
      </label>
      {record && (
        <label className="flex flex-col gap-1">
          <span className="flex justify-between text-xs">
            <span>{voiceText.introduction.esik}</span>
            <span className="tabular-nums">{record.esik.toFixed(2)}</span>
          </span>
          <input
            type="range"
            min={0.25}
            max={0.8}
            step={0.05}
            value={record.esik}
            onChange={(e) => update({ esik: Number(e.target.value) })}
            aria-label={voiceText.introduction.thresholdLabel}
            className="accent-[var(--ring)]"
          />
          {voice.lastSimilarity !== null && (
            <span className="text-subtle-foreground text-xs tabular-nums">
              {voiceText.introduction.lastSimilarity(voice.lastSimilarity.toFixed(2))}
            </span>
          )}
        </label>
      )}
      {error && <p className="text-status-error text-xs">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={start}
          disabled={voice.durum !== "kapali"}
          title={voice.durum !== "kapali" ? voiceText.introduction.closeFirst : undefined}
          className="hover:bg-muted flex-1 rounded-lg border px-2 py-1.5 text-xs font-medium disabled:opacity-50"
        >
          {record ? voiceText.introduction.reintroduce : voiceText.introduction.baslik}
        </button>
        {record && (
          <button
            type="button"
            onClick={() => writeRecord(null)}
            className="text-muted-foreground hover:bg-muted rounded-lg px-2 py-1.5 text-xs"
          >
            {voiceText.introduction.del}
          </button>
        )}
      </div>
    </div>
  );
}
