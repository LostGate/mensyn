"use client";
// Kartın sol altında bağlam halkası (Claude Code'daki gibi): küçük yay + token sayısı ("118K").
// Ölçek eski çubukla aynı (300K'da tam dolu; ui/context-bar.tsx); renk eşiğe göre yeşil → amber →
// kırmızı. Tıklanınca yanında bağlam katmanı açılır (context-view.tsx: canlı toplam ve ondan tahmin edilen
// kategori dökümü). Halka canlı toplamı gösterir (statusline, her model cevabından sonra). Durağandır:
// yalnız değer değişince yay geçişle uzar (kare saatine bağlı değil).
import { CONTEXT_THRESHOLDS, contextRatio, shortToken } from "@/components/ui/context-bar";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

/** Halkanın rengi: eşiğe göre (kartlar iki temada da koyu, terminal paleti). */
export function ringColor(token: number): string {
  if (token <= CONTEXT_THRESHOLDS.yesil) return "var(--terminal-bitti)";
  if (token <= CONTEXT_THRESHOLDS.orangeEnd) return "var(--terminal-onay)";
  return "var(--terminal-hata)";
}

const R = 5.25;
const CIRCUMFERENCE = 2 * Math.PI * R;

export function ContextRing({
  token,
  acik: open,
  onToggle,
  dim = false,
}: {
  token: number | null | undefined;
  acik: boolean;
  /** Tıklanan düğme verilir: katman ona bağlı açılır. */
  onToggle: (trigger: HTMLElement) => void;
  /** Boştaki kartta daha sakin. */
  dim?: boolean;
}) {
  const measure = token ?? null;
  const ratio = measure === null ? 0 : contextRatio(measure);
  const arc = ratio > 0 ? Math.max(ratio, 0.04) : 0;
  return (
    <button
      type="button"
      data-baglam-halkasi={measure ?? "yok"}
      aria-expanded={open}
      aria-label={
        measure === null
          ? teamExtraText.contextNotMeasured
          : teamExtraText.baglamToken(shortToken(measure))
      }
      title={measure === null ? teamExtraText.contextNotMeasuredYet : teamExtraText.baglamDokumu}
      disabled={measure === null}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(e.currentTarget);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className={cn(
        "pointer-events-auto -mx-2 -my-1 flex items-center gap-2 rounded-md px-2 py-1 text-[12px] leading-none tracking-[-0.005em] tabular-nums transition-[background-color,color,opacity] duration-(--sure-hizli) ease-out outline-none focus-visible:ring-1 focus-visible:ring-white/25 disabled:cursor-default",
        open
          ? "bg-white/[0.08] text-terminal-fg"
          : "text-terminal-muted enabled:hover:bg-white/[0.06] enabled:hover:text-terminal-soft",
        dim && !open && "opacity-80",
      )}
    >
      <svg viewBox="0 0 14 14" className="size-3.5 shrink-0 -rotate-90" aria-hidden>
        <circle
          cx="7"
          cy="7"
          r={R}
          fill="none"
          stroke="rgb(255 255 255 / 0.12)"
          strokeWidth="1.75"
        />
        {arc > 0 && (
          <circle
            cx="7"
            cy="7"
            r={R}
            fill="none"
            stroke={ringColor(measure!)}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeDasharray={`${(arc * CIRCUMFERENCE).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
            className="transition-[stroke-dasharray,stroke] duration-(--sure-orta) ease-out"
          />
        )}
      </svg>
      <span data-baglam-sayi>{measure === null ? "—" : shortToken(measure)}</span>
    </button>
  );
}
