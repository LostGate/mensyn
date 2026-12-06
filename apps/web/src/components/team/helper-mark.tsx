"use client";
// Kartın alt ortasındaki yardımcı ajan işareti: her yardımcıya bir nokta (sırayla nabız atar) +
// "2 yardımcı çalışıyor" (dar kartta "2 yardımcı"). Fable modelli yardımcı bu sayıya girmez: yanında
// halkalı lavanta noktası ve "Fable" etiketiyle ayrı durur (ikisi birden varsa dar kartta yalnız rakam). Gelirken aşağıdan bulanıktan netleşir,
// sayı değişince yalnız rakam ve nokta değişir, yardımcı kalmayınca son hâliyle solarak çıkar
// (globals.css .yardimci-isaret).
import { useRef, useState } from "react";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { useFrameAnimation, drawHelper } from "@/components/face/frame-clock";
import { AILE } from "@/components/face/face-state";

export function HelperMarker({ sayi: number, fable = 0 }: { sayi: number; fable?: number }) {
  // Çıkarken son sayılar tutulur (boş metne düşüp zıplamasın).
  const [last, setLast] = useState({ sayi: number, fable });
  const visible = number + fable > 0;
  if (visible && (number !== last.sayi || fable !== last.fable)) setLast({ sayi: number, fable });
  const n = visible ? number : last.sayi;
  const f = visible ? fable : last.fable;
  if (n + f <= 0) return null;
  const fableName = f > 1 ? `${f} Fable` : "Fable";
  return (
    <span
      data-yardimci-isareti={visible ? n : 0}
      data-fable-isareti={visible ? f : 0}
      aria-hidden={!visible || undefined}
      title={visible ? teamExtraText.helperHint(n, f) : undefined}
      className={cn(
        "yardimci-isaret pointer-events-none absolute bottom-3 left-1/2 z-10 flex h-[11px] -translate-x-1/2 items-center gap-3 text-[11px] leading-none tracking-[-0.005em] whitespace-nowrap text-terminal-soft",
        !visible && "yardimci-isaret-gizli",
      )}
    >
      {n > 0 && (
        <span className="flex items-center gap-1.5">
          <span className="flex items-center gap-[3px]" aria-hidden>
            {Array.from({ length: Math.min(n, 3) }, (_, i) => (
              <HelperDot key={i} sira={i} />
            ))}
          </span>
          <span>
            <span key={n} className="animate-rozet inline-block tabular-nums">
              {n}
            </span>
            {/* Fable de varsa dar kartta yalnız rakam: bağlam etiketine ve süreye yaslanmasın. */}
            <span className={cn(f > 0 && "hidden @min-[360px]/kart:inline")}>
              {teamExtraText.yardimci(n)}
            </span>
            {!f && (
              <span className="hidden @min-[360px]/kart:inline">{teamExtraText.calisiyor}</span>
            )}
          </span>
        </span>
      )}
      {f > 0 && (
        <span data-fable className="flex items-center gap-1.5">
          <FableDot sira={Math.min(n, 3)} />
          <span key={f} className="animate-rozet inline-block">
            {fableName}
            {!n && (
              <span className="hidden @min-[360px]/kart:inline">{teamExtraText.calisiyor}</span>
            )}
          </span>
        </span>
      )}
    </span>
  );
}

/** Sırayla nabız atan nokta (eski .yardimci-nokta, 150 ms arayla); kare saatiyle çizilir. */
function HelperDot({ sira: order }: { sira: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const delay = order * 0.15;
  useFrameAnimation(ref, (el, seconds) => drawHelper(el, seconds, delay));
  return (
    <span ref={ref} className="size-[5px] rounded-full" style={{ background: AILE.bekleme.css }} />
  );
}

/**
 * Fable noktası: aynı nabız, lavanta (düşünce ailesi) ve ince halka; renge bakmadan da ayrılır.
 * Normal noktaların ardından sırasını alır.
 */
function FableDot({ sira: order }: { sira: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrameAnimation(ref, (el, seconds) => drawHelper(el, seconds, order * 0.15));
  return (
    <span
      ref={ref}
      aria-hidden
      className="size-[5px] rounded-full"
      style={{
        background: AILE.dusunce.css,
        boxShadow: `0 0 0 1.5px color-mix(in oklab, ${AILE.dusunce.css} 45%, transparent)`,
      }}
    />
  );
}
