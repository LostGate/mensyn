"use client";
// Çalışan ekip kartının gövdesi (2026-12-03): kartın ana bilgisi adım ilerlemesi. Üstte proje ve iş
// adı, sağ üst köşede küçük canlı yüz; altta "2/5" oranı, bölmeli ince çubuk ve şu anki adımın metni.
// İlerlemeye tıklanınca adım listesi yanında açılır (card-layer.tsx). Adım listesi yoksa (iş defterinde adım
// yazılmamış) yalnız ne yaptığı yazar.
import type { TaskStep } from "@workspace/shared";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import type { Progress } from "@/lib/team-card";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

/** Bölmeli ilerleme çubuğu: her adım bir bölme; biten dolu, süren yarı dolu, bekleyen iz. */
function Partitions({ adimlar: steps, renk: color }: { adimlar: TaskStep[]; renk: string }) {
  return (
    <span className="flex h-[3px] min-w-0 flex-1 gap-[3px]" aria-hidden>
      {steps.map((a, i) => (
        <span
          key={i}
          className="relative h-full min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.08]"
        >
          <span
            className="absolute inset-y-0 left-0 rounded-full transition-[width,opacity] duration-(--sure-orta) ease-out"
            style={{
              background: color,
              width: a.status === "bitti" ? "100%" : a.status === "suruyor" ? "50%" : "0%",
              opacity: a.status === "bitti" ? 0.9 : 0.55,
            }}
          />
        </span>
      ))}
    </span>
  );
}

export function WorkerBody({
  ilerleme: g,
  fallbackText,
  renk: color,
  face,
  stepOpen,
  onStepToggle,
}: {
  ilerleme: Progress;
  /** Adım ve iş bilgisi yokken şu anki etkinlik (rozet metni). */
  fallbackText: string;
  /** Durumun rengi (ilerleme dolgusu). */
  renk: string;
  /** Sağ üst köşedeki küçük canlı yüz. */
  face: ReactNode;
  stepOpen: boolean;
  /** Tıklanan ilerleme düğmesi verilir: adım katmanı ona bağlı açılır. */
  onStepToggle: (trigger: HTMLElement) => void;
}) {
  const numbered = g.toplam !== null && g.toplam > 0;
  const now = g.simdi ?? fallbackText;
  return (
    <div
      data-kart-govde="calisiyor"
      className="kart-orta pointer-events-none absolute inset-0 z-10 flex flex-col px-4 pt-1 pb-10"
    >
      <div className="flex min-h-0 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
          {g.proje && (
            <span data-kart-proje className="truncate text-[12px] leading-4 text-terminal-muted">
              {g.proje}
            </span>
          )}
          {g.baslik && (
            <span
              data-is-basligi="net"
              title={g.baslik}
              className="line-clamp-2 text-[15px] leading-[21px] font-medium tracking-[-0.012em] text-pretty text-terminal-fg [overflow-wrap:anywhere]"
            >
              <span key={g.baslik} className="animate-rozet">
                {g.baslik}
              </span>
            </span>
          )}
        </div>
        {face}
      </div>
      {/* Başlıkla ilerleme arası 16–40 px: büyük kartta içerik üstte toplanır, ortada boşluk açılmaz. */}
      <span aria-hidden className="max-h-10 min-h-4 flex-1" />
      <button
        type="button"
        data-kart-ilerleme={numbered ? `${g.tamam}/${g.toplam}` : "yok"}
        aria-expanded={numbered ? stepOpen : undefined}
        disabled={!numbered}
        onClick={(e) => {
          e.stopPropagation();
          onStepToggle(e.currentTarget);
        }}
        onKeyDown={(e) => e.stopPropagation()}
        title={numbered ? teamExtraText.showSteps : undefined}
        className={cn(
          "pointer-events-auto -mx-2 flex flex-col gap-2 rounded-lg px-2 py-2 text-left outline-none transition-colors duration-(--sure-hizli) ease-out focus-visible:ring-1 focus-visible:ring-white/25 disabled:pointer-events-none",
          numbered && "hover:bg-white/[0.05]",
          stepOpen && "bg-white/[0.06]",
        )}
      >
        {numbered && (
          <span className="flex items-center gap-3 text-[12px] leading-4 tabular-nums">
            <span className="shrink-0">
              <span className="font-medium text-terminal-fg">{g.tamam}</span>
              <span className="text-terminal-muted">{teamExtraText.stepTotal(g.toplam!)}</span>
            </span>
            <Partitions adimlar={g.adimlar} renk={color} />
          </span>
        )}
        <span
          data-kart-simdi
          title={now}
          className="line-clamp-2 text-[13px] leading-[19px] tracking-[-0.005em] text-terminal-soft [overflow-wrap:anywhere]"
        >
          <span key={now} className="animate-rozet">
            {now}
          </span>
        </span>
      </button>
    </div>
  );
}

/** Adım listesi: biten onay işaretli ve sönük, süren durum renginde nokta, bekleyen boş halka. */
export function StepList({ adimlar: steps, renk: color }: { adimlar: TaskStep[]; renk: string }) {
  return (
    <ol data-adim-listesi className="flex flex-col gap-0.5 text-[13px] leading-[19px]">
      {steps.map((a, i) => (
        <li key={i} className="flex items-start gap-3 py-1">
          <span className="mt-[2px] flex size-3.5 shrink-0 items-center justify-center" aria-hidden>
            {a.status === "bitti" ? (
              <Check className="size-3 text-terminal-muted" strokeWidth={2.5} />
            ) : a.status === "suruyor" ? (
              <span className="size-[7px] rounded-full" style={{ background: color }} />
            ) : (
              <span className="size-[7px] rounded-full ring-1 ring-white/25 ring-inset" />
            )}
          </span>
          <span
            className={cn(
              "min-w-0 [overflow-wrap:anywhere]",
              a.status === "bitti"
                ? "text-terminal-muted"
                : a.status === "suruyor"
                  ? "text-terminal-fg"
                  : "text-terminal-soft",
            )}
          >
            <span className="mr-1.5 text-terminal-muted tabular-nums">{i + 1}.</span>
            {a.text}
          </span>
        </li>
      ))}
    </ol>
  );
}
