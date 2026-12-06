"use client";

// Sesli mod perdesi (2026-10-18): ses modu açıkken tüm pencereyi kaplar; ekranda yalnız noktalı küre
// durur (yazı, panel, çerçeve yok). Kapatma düğmesi yalnız fare kıpırdayınca belirir, 2,5 sn sonra
// söner; Esc ve Ctrl+Shift+Boşluk her zaman çalışır (use-konusma-modu).
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { voiceText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { startLight } from "./live-light";
import type { SpeechMode } from "./use-speech-mode";

const readColor = (token: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(token).trim() || "#888888";

export function VoiceModeOverlay({ ses: voice }: { ses: SpeechMode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const voiceRef = useRef(voice);
  useEffect(() => {
    voiceRef.current = voice;
  });
  const open = voice.durum !== "kapali";
  // Kapanınca küre söner, perde ardından kalkar.
  const [visible, setVisible] = useState(open);
  const [button, setButton] = useState(false);

  useEffect(() => {
    if (open) {
      const a = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(a);
    }
    const z = window.setTimeout(() => setVisible(false), 600);
    return () => window.clearTimeout(z);
  }, [open]);

  useEffect(() => {
    if (!visible || !canvas.current) return;
    return startLight(canvas.current, {
      durum: () => voiceRef.current.durum,
      analysis: () => {
        const s = voiceRef.current;
        return s.durum === "konusuyor"
          ? s.exitAnalysis
          : s.durum === "dinliyor"
            ? s.entryAnalysis
            : null;
      },
      renk: readColor,
    });
  }, [visible]);

  useEffect(() => {
    if (!button) return;
    const z = window.setTimeout(() => setButton(false), 2500);
    return () => window.clearTimeout(z);
  }, [button]);

  if (!open && !visible) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={voiceText.sesliMod}
      data-sesli-mod-perdesi={voice.durum}
      onPointerMove={() => setButton(true)}
      onPointerDown={() => setButton(true)}
      className={cn(
        "bg-background fixed inset-0 z-[100] transition-opacity duration-500 ease-out",
        open && !voice.closing ? "opacity-100" : "opacity-0",
      )}
    >
      <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />
      <button
        type="button"
        onClick={voice.kapat}
        onFocus={() => setButton(true)}
        aria-label={voiceText.closeVoiceModeEsc}
        title={voiceText.closeEsc}
        className={cn(
          "text-muted-foreground hover:text-foreground hover:bg-muted basilir absolute top-[max(1rem,env(safe-area-inset-top))] right-4 inline-flex cercevesiz:top-[calc(var(--guvenli-ust)+0.75rem)] size-10 items-center justify-center rounded-full transition-[opacity,background-color,color] duration-(--sure-yuzey)",
          button ? "opacity-100" : "pointer-events-none opacity-0 focus-visible:opacity-100",
          // Dokunmatikte fare hareketi yok: kapatma düğmesi hep görünür ve dokunulur (çıkış gizlenmez).
          "[@media(pointer:coarse)]:pointer-events-auto [@media(pointer:coarse)]:opacity-100",
        )}
      >
        <X className="size-5" />
      </button>
    </div>
  );
}
