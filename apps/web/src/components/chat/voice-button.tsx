"use client";

// Sesli yazma: tarayıcının kendi konuşma tanıması (Türkçe). Kurulum yok; Edge/Chrome sesi
// Microsoft/Google tanıma servisine gönderir, iPhone'da Safari Siri altyapısını kullanır.
// Desteklenmeyen tarayıcıda düğme görünmez. Konuşma metni yazma kutusuna eklenir, gönderilmez.
import { Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { local } from "@/lib/language";
import { cn } from "@/lib/utils";

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceButton({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (text: string) => void;
  label: string;
}) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const base = useRef("");
  const finals = useRef("");

  useEffect(() => setSupported(recognitionCtor() !== null), []);
  useEffect(() => () => rec.current?.stop(), []);
  if (!supported) return null;

  const toggle = () => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = local();
    r.continuous = true;
    r.interimResults = true;
    base.current = value.trim();
    finals.current = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) finals.current += res[0].transcript;
        else interim += res[0].transcript;
      }
      const spoken = `${finals.current}${interim}`.trim();
      onChange([base.current, spoken].filter(Boolean).join(" "));
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  };

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        toggle();
      }}
      aria-label={label}
      title={label}
      aria-pressed={listening}
      className={cn(
        "basilir transition-soft inline-flex size-8 items-center justify-center rounded-lg transition-colors",
        listening
          ? "bg-status-error/15 text-status-error animate-pulse"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Mic className="size-4" />
    </button>
  );
}
