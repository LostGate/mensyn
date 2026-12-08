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
      className="kart-orta pointer-events-none absolute inset-0 z-10 flex flex-col justify-center px-4 pt-1 pb-9"
    >
      {/* Metin sütunu satırın boyunu alır ve taşanı keser: kısa kartta başlık ilerlemenin üstüne binmez
          (yüz kendi yerinde, self-start). Satır sayıları kart boyuna göre globals.css'te (kart-orta). */}
      <div className="flex min-h-0 gap-3">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 overflow-hidden pt-1">
          {g.proje && (
            <span data-kart-proje className="truncate text-[12px] leading-4 text-terminal-muted">
              {g.proje}
            </span>
          )}
          {g.baslik && (
            <span
              data-is-basligi="net"
              title={g.baslik}
              // Büyük kartta 19 px'e kadar büyür; yükseklik payıyla (10cqh) sınırlı: 150 px iç
              // yüksekliğin altında 15 px kalır, satır sınırı hesabı (globals.css) bozulmaz.
              className="line-clamp-2 text-[length:clamp(15px,min(4.6cqw,10cqh),19px)] leading-[1.4] font-medium tracking-[-0.012em] text-pretty text-terminal-fg [overflow-wrap:anywhere]"
            >
              <span key={g.baslik} className="animate-rozet">
                {g.baslik}
              </span>
            </span>
          )}
        </div>
        {face}
      </div>
      {/* Başlıkla ilerleme arası 4–24 px; blok gövdede dikey ortalı (bekleyen ve boştaki kart gibi):
          büyük kartta boşluk üstte ve altta eşit kalır, ortada ya da altta delik açılmaz. En kısa
          kartta (184 px) ara 4 px, yer başlığa kalır. */}
      <span aria-hidden className="max-h-6 min-h-1 flex-1" />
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
    <ol data-adim-listesi className="flex flex-col text-[13px] leading-[19px]">
      {steps.map((a, i) => (
        <li key={i} className="flex items-start gap-3 py-1">
          <span className="flex h-[19px] w-3.5 shrink-0 items-center justify-center" aria-hidden>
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
            <span className="mr-2 text-terminal-muted tabular-nums">{i + 1}.</span>
            {a.text}
          </span>
        </li>
      ))}
    </ol>
  );
}
