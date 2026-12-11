"use client";
// "Terminal ve özet" görünümünde kart başlığının altındaki tek satır: çalışırken adım oranı ve iş
// başlığı (yoksa şu anki adım), beklerken neyi beklediği, boştayken son işi. Oran düğmesi adım
// listesini açar (ayrıntılı karttaki gibi). Kare saatine bağlanmaz: yalnız veri değişince çizilir.
import type { ReactNode } from "react";
import type { CardState, IdleInfo, Progress } from "@/lib/team-card";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

/** "/4 adım": dar kartta (380 px altı) yalnız "/4" kalır, satır iş başlığına kalır. */
function StepTotal({ n }: { n: number }) {
  const total = teamExtraText.stepTotal(n);
  const cut = total.indexOf(" ");
  if (cut < 0) return <span className="text-terminal-muted">{total}</span>;
  return (
    <span className="text-terminal-muted">
      {total.slice(0, cut)}
      <span className="@max-[379.98px]/kart:hidden">{total.slice(cut)}</span>
    </span>
  );
}

export function CardSummary({
  state,
  ilerleme: g,
  fallbackText,
  pendingText,
  idle,
  renk: color,
  stepOpen,
  onStepToggle,
  aside,
}: {
  state: CardState;
  ilerleme: Progress;
  fallbackText: string;
  /** Bekleyen işin özeti (izin, soru); yoksa rozet metni kullanılır. */
  pendingText: string | undefined;
  idle: IdleInfo;
  renk: string;
  stepOpen: boolean;
  onStepToggle: (trigger: HTMLElement) => void;
  /** Satırın sağı: süre ve bağlam halkası. */
  aside?: ReactNode;
}) {
  const numbered = state === "calisiyor" && g.toplam !== null && g.toplam > 0;
  const text =
    state === "calisiyor"
      ? (g.baslik ?? g.simdi ?? fallbackText)
      : state === "bekliyor"
        ? (pendingText ?? fallbackText)
        : state === "bosta"
          ? idle.teslim
            ? // Teslim edilmiş iş: sakin ibare önce (satır dar; başlık kesilse de durum okunur).
              [idle.teslim, idle.sonIs].filter(Boolean).join(" · ")
            : idle.acik
              ? [idle.acik.label, idle.sonIs].filter(Boolean).join(" · ")
              : idle.sonIs
                ? `${teamExtraText.sonIs}${idle.sonIs}`
                : teamExtraText.taskWaiting
          : teamExtraText.terminalClosed;
  return (
    <div
      data-kart-ozet={state}
      className="relative z-20 flex h-6 shrink-0 items-center gap-2 pr-3 pl-4 text-[12px] leading-4"
    >
      {numbered && (
        <button
          type="button"
          data-kart-ilerleme={`${g.tamam}/${g.toplam}`}
          aria-expanded={stepOpen}
          title={teamExtraText.showSteps}
          onClick={(e) => {
            e.stopPropagation();
            onStepToggle(e.currentTarget);
          }}
          className={cn(
            "-ml-1.5 flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 tabular-nums outline-none transition-colors duration-(--sure-hizli) ease-out hover:bg-white/[0.06] focus-visible:ring-1 focus-visible:ring-white/25",
            stepOpen && "bg-white/[0.08]",
          )}
        >
          <span className="size-1.5 rounded-full" style={{ background: color }} aria-hidden />
          <span className="whitespace-nowrap">
            <span className="font-medium text-terminal-fg">{g.tamam}</span>
            <StepTotal n={g.toplam!} />
          </span>
        </button>
      )}
      <span
        title={text}
        className={cn(
          "min-w-0 truncate tracking-[-0.005em]",
          state === "calisiyor"
            ? "font-medium text-terminal-fg"
            : state === "bekliyor"
              ? "text-terminal-onay"
              : "text-terminal-muted",
        )}
      >
        <span key={text} className="animate-rozet">
          {text}
        </span>
      </span>
      {aside && <span className="ml-auto flex shrink-0 items-center gap-1 pl-2">{aside}</span>}
    </div>
  );
}
