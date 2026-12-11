"use client";

// Konuşma düğmesinin yanındaki ses ayarları: cihaz tonu, ses seviyesi, kendiliğinden kapanma ve takip
// penceresi, konuşmacı doğrulama ve tanı modu. Ayarlar bu cihazda saklanır.
import { Settings2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { voiceText } from "@/lib/strings-extra";
import { PlaybackSettings } from "./playback-setting";
import { SpeakerSettings } from "./speaker-setting";
import { DIAGNOSTICS_KEY, type SpeechMode } from "./use-speech-mode";

export function VoiceSettings({ ses: voice }: { ses: SpeechMode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** Masaüstünde panel düğmenin üstüne sabitlenir (gövdeye taşındığı için konumu buradan). */
  const [place, setPlace] = useState<{ left: number; bottom: number; maxH: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      setPlace({
        left: Math.max(8, Math.min(r.left, window.innerWidth - 264)),
        bottom: window.innerHeight - r.top + 8,
        maxH: Math.max(160, r.top - 16),
      });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);
  const [diagnostics, setDiagnostics] = useState(() => {
    try {
      return window.localStorage.getItem(DIAGNOSTICS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const changeDiagnose = (v: boolean) => {
    setDiagnostics(v);
    try {
      window.localStorage.setItem(DIAGNOSTICS_KEY, v ? "1" : "0");
    } catch {
      // depolama kapalı
    }
  };

  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!box.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", out);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", out);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={voiceText.ayarlar}
        aria-label={voiceText.ayarlar}
        aria-expanded={open}
        className="text-muted-foreground hover:text-foreground hover:bg-muted basilir inline-flex size-8 items-center justify-center rounded-lg"
      >
        <Settings2 className="size-4" aria-hidden />
      </button>
      {open &&
        // Gövdeye taşınır (portal): sohbetin iş listesi ve telefonda sekme çubuğu panelin üstüne
        // çizilmesin. Telefonda alttan açılan tam genişlik sayfa, sekme çubuğunu da örter.
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[70] hidden bg-black/30 mobil:block"
              aria-hidden
              onClick={() => setOpen(false)}
            />
            <div
              ref={panel}
              style={
                place
                  ? { left: place.left, bottom: place.bottom, maxHeight: place.maxH }
                  : undefined
              }
              className="bg-card shadow-pop fixed z-[70] flex w-64 flex-col gap-3 overflow-y-auto rounded-xl border p-3 text-[13px] mobil:inset-x-0 mobil:top-auto mobil:bottom-0! mobil:left-0! mobil:max-h-[85dvh]! mobil:w-full mobil:gap-4 mobil:rounded-t-2xl mobil:rounded-b-none mobil:border-x-0 mobil:border-b-0 mobil:px-[max(1rem,env(safe-area-inset-left))] mobil:pt-2 mobil:pb-[calc(env(safe-area-inset-bottom)+1rem)] mobil:text-[15px]"
              role="dialog"
              aria-label={voiceText.ayarlar}
            >
              <div className="hidden items-center justify-between mobil:flex">
                <span className="bg-border mx-auto my-1 h-1 w-10 rounded-full" aria-hidden />
              </div>
              <div className="hidden items-center justify-between mobil:flex">
                <span className="text-base font-semibold">{voiceText.ayarlar}</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={voiceText.kapat}
                  className="text-muted-foreground hover:bg-muted inline-flex size-11 items-center justify-center rounded-full"
                >
                  <X className="size-5" />
                </button>
              </div>
              <PlaybackSettings ses={voice} />
              <SpeakerSettings ses={voice} />
              <label className="flex items-start gap-2 border-t pt-3">
                <input
                  type="checkbox"
                  checked={diagnostics}
                  onChange={(e) => changeDiagnose(e.target.checked)}
                  className="mt-0.5 accent-[var(--ring)]"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{voiceText.diagnoseMode}</span>
                  <span className="text-muted-foreground text-xs leading-relaxed">
                    {voiceText.diagnoseDescription}
                  </span>
                </span>
              </label>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
