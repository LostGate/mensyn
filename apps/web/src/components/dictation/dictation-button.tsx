"use client";

// Sohbet kutusundaki dikte düğmesi: boşta mikrofon; kayıtta ince seviye çubukları, süre ve bitir
// karesi (tıklayınca biter); yazıya çevirirken dönen gösterge.
import { Loader2, Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dictationTexts as t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { Dictation } from "./use-dictation";

const BAR_WEIGHT = [0.5, 0.78, 1, 0.72, 0.46];
/** Sessizlikte çubuklar nokta kadar kalır. (Tailwind'in scale-y sınıfı `scale` özelliğini kullanır ve
 *  satır içi transform'la çarpılır; bu yüzden başlangıç da transform'la verilir.) */
const IDLE = "scaleY(0.18)";

/** Mikrofon seviyesini beş ince çubukla gösterir (DOM'a doğrudan yazar; React her karede çizmez). */
function LevelBars({ analysis }: { analysis: AnalyserNode | null }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !analysis) return;
    const bars = [...el.children] as HTMLElement[];
    const buf = new Uint8Array(new ArrayBuffer(analysis.fftSize));
    let level = 0;
    let frame = 0;
    const draw = () => {
      analysis.getByteTimeDomainData(buf);
      let top = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i]! - 128) / 128;
        top += v * v;
      }
      const target = Math.min(1, Math.sqrt(top / buf.length) * 5);
      // Hızlı yükselir, yavaş söner.
      level = target > level ? level + (target - level) * 0.6 : level * 0.88 + target * 0.12;
      const time = performance.now() / 160;
      bars.forEach((c, i) => {
        const wave = 0.82 + 0.18 * Math.sin(time + i * 1.7);
        const o = Math.max(0.18, Math.min(1, level * BAR_WEIGHT[i]! * wave * 1.25));
        c.style.transform = `scaleY(${o.toFixed(3)})`;
      });
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      for (const c of bars) c.style.transform = IDLE;
    };
  }, [analysis]);
  return (
    <span ref={box} className="flex h-3.5 items-center gap-[3px]" aria-hidden>
      {BAR_WEIGHT.map((_, i) => (
        <span
          key={i}
          className="bg-foreground/75 h-full w-[2px] origin-center rounded-full"
          style={{ transform: IDLE }}
        />
      ))}
    </span>
  );
}

function durationText(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function Duration({ baslangic: startTime }: { baslangic: number | null }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (startTime === null) return;
    const z = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(z);
  }, [startTime]);
  return (
    <span className="text-foreground/80 min-w-[2.1rem] text-left font-sans text-[12.5px] leading-none tabular-nums">
      {durationText(startTime === null ? 0 : now - startTime)}
    </span>
  );
}

export function DictationButton({
  dictation,
  className,
}: {
  dictation: Dictation;
  className?: string;
}) {
  const { durum: status } = dictation;
  if (status === "cevriliyor") {
    return (
      <span
        role="status"
        aria-label={t.converting}
        title={t.converting}
        className={cn(
          "text-muted-foreground inline-flex size-8 shrink-0 items-center justify-center rounded-lg",
          className,
        )}
      >
        <Loader2 className="size-[17px] animate-spin" />
      </span>
    );
  }
  if (status === "kayit" || status === "hazirlaniyor") {
    return (
      <button
        type="button"
        data-dikte="kayit"
        onClick={(e) => {
          e.stopPropagation();
          dictation.finish();
        }}
        aria-label={t.finish}
        title={t.finish}
        className={cn(
          "bg-muted hover:bg-border/70 basilir animate-rozet inline-flex h-8 shrink-0 items-center gap-2 rounded-lg pr-2 pl-2.5 active:scale-[0.96]",
          status === "hazirlaniyor" && "opacity-70",
          className,
        )}
      >
        <LevelBars analysis={dictation.analysis} />
        <Duration baslangic={dictation.baslangic} />
        <span className="flex size-4 items-center justify-center" aria-hidden>
          <span className="bg-status-error size-[9px] rounded-[2.5px]" />
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      data-dikte="bos"
      onClick={(e) => {
        e.stopPropagation();
        dictation.start();
      }}
      aria-label={t.button}
      title={t.ipucu}
      className={cn(
        "text-muted-foreground hover:text-foreground hover:bg-muted basilir inline-flex size-8 shrink-0 items-center justify-center rounded-lg active:scale-[0.92]",
        className,
      )}
    >
      <Mic className="size-[18px]" />
    </button>
  );
}
