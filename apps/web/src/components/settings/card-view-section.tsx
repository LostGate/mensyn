"use client";

// Ayarlar > Tema > Çalışan kartları: ekip ekranındaki kartın görünümü (ayrıntılı / terminal ve özet /
// yalnız terminal). Her seçenekte iki küçük kart: soldaki çalışıyor, sağdaki boşta. Renkler o anki
// temanın gerçek kart belirteçlerinden (--terminal-*) gelir; tema değişince önizleme de değişir.
import { Check } from "lucide-react";
import {
  CARD_VIEWS,
  DEFAULT_CARD_VIEW,
  selectCardView,
  useCardView,
  type CardView,
} from "@/lib/card-view";
import { settingsText } from "@/lib/strings-settings";
import { cn } from "@/lib/utils";

/** Ekip maskotunun silueti (idle-body.tsx ile aynı biçim), durum renginde; gözler koyu. */
function MiniMascot({ live, className }: { live: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 96 80" className={cn("block", className)} aria-hidden>
      <g className={live ? "fill-terminal-calisiyor" : "fill-terminal-fg/10"} stroke="none">
        <rect x="27.5" y="56.5" width="11" height="12" rx="3.5" />
        <rect x="57.5" y="56.5" width="11" height="12" rx="3.5" />
        <rect x="9.5" y="31.5" width="12" height="13" rx="4.5" />
        <rect x="74.5" y="31.5" width="12" height="13" rx="4.5" />
        <rect x="18.5" y="14.5" width="59" height="45" rx="11" />
      </g>
      <g
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        className={live ? "stroke-terminal-bg" : "stroke-terminal-fg/25"}
      >
        {live ? (
          <>
            <path d="M39 33v8" />
            <path d="M57 33v8" />
          </>
        ) : (
          <>
            <path d="M34 36.5q4.75 4 9.5 0" />
            <path d="M52.5 36.5q4.75 4 9.5 0" />
          </>
        )}
      </g>
    </svg>
  );
}

const bar = "block h-[3px] shrink-0 rounded-full";

/** Kart başlığı: ad ve durum (nokta + etiket). */
function MiniHeader({ live }: { live: boolean }) {
  return (
    <div className="flex items-center gap-1 px-2 pt-2 pb-1">
      <span className={cn(bar, "w-5", live ? "bg-terminal-fg/85" : "bg-terminal-soft/60")} />
      <span className={cn(bar, "bg-terminal-muted/50 w-2.5")} />
      <span
        className={cn(
          "ml-auto size-[5px] rounded-full",
          live ? "bg-terminal-calisiyor" : "bg-terminal-muted/60",
        )}
      />
      <span
        className={cn(bar, "w-4", live ? "bg-terminal-calisiyor/70" : "bg-terminal-muted/40")}
      />
    </div>
  );
}

/** Alt satır: solda bağlam halkası, sağda süre. */
function MiniFooter({ live }: { live: boolean }) {
  return (
    <div className="mt-auto flex items-center px-2 pb-1.5">
      <span className="ring-terminal-muted/50 size-[7px] rounded-full ring-[1.5px]" />
      {live && <span className={cn(bar, "bg-terminal-muted/60 ml-auto w-3")} />}
    </div>
  );
}

/**
 * Claude Code ekranının kabası: araç satırları (● ad(…)), girintili sonuç (⎿), en altta iki çizgi
 * arasında giriş satırı. `rows` kaç satırın sığacağı.
 */
function MiniTerminal({ live, rows }: { live: boolean; rows: number }) {
  const lines = [
    { tool: true, w: "w-10" },
    { tool: false, w: "w-7" },
    { tool: true, w: "w-12" },
    { tool: false, w: "w-5", diff: true },
    { tool: true, w: "w-8" },
  ].slice(-rows);
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end gap-[3px] px-2 pb-1">
      {lines.map((l, i) => (
        <span key={i} className="flex items-center gap-[3px]">
          {l.tool ? (
            <span
              className={cn(
                "size-[3px] rounded-full",
                live && i === lines.length - 1 ? "bg-terminal-calisiyor" : "bg-terminal-fg/70",
              )}
            />
          ) : (
            <span className="bg-terminal-muted/50 ml-[3px] h-[3px] w-[3px] rounded-[1px]" />
          )}
          <span className={cn(bar, l.w, l.tool ? "bg-terminal-fg/55" : "bg-terminal-muted/45")} />
          {/* Değişiklik satırı (Update): yeşil zeminli eklenen satır. */}
          {l.diff && <span className={cn(bar, "bg-terminal-bitti/45 w-6")} />}
        </span>
      ))}
      <span className="bg-terminal-muted/35 mt-0.5 block h-px" />
      <span className="flex items-center gap-[3px]">
        <span className="bg-terminal-fg/60 h-[3px] w-[3px] rounded-[1px]" />
        {live && <span className="bg-brand-strong h-[5px] w-[2px]" />}
      </span>
      <span className="bg-terminal-muted/35 block h-px" />
    </div>
  );
}

function MiniCard({ view, live }: { view: CardView; live: boolean }) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-md ring-1 ring-inset",
        live || view !== "ayrintili"
          ? "bg-terminal-bg ring-(color:--terminal-halka)"
          : "bg-terminal-bg-bosta ring-(color:--terminal-halka-bosta)",
      )}
    >
      <MiniHeader live={live} />
      {view === "ayrintili" &&
        (live ? (
          <div className="flex min-h-0 flex-1 gap-1 px-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
              <span className={cn(bar, "bg-terminal-fg/80 w-full")} />
              <span className={cn(bar, "bg-terminal-muted/60 w-3/4")} />
              <span className="bg-terminal-muted/25 mt-1 block h-[2px] rounded-full">
                <span className="bg-terminal-calisiyor block h-full w-2/3 rounded-full" />
              </span>
            </div>
            <MiniMascot live className="w-6 shrink-0" />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1">
            <MiniMascot live={false} className="w-6" />
            <span className={cn(bar, "bg-terminal-muted/40 w-7")} />
          </div>
        ))}
      {view === "karma" && (
        <>
          {/* Özet satırı: son adım; sağda süre ve bağlam halkası. */}
          <div className="flex items-center gap-1 px-2 pb-1">
            {live && <span className="bg-terminal-calisiyor size-[3px] rounded-full" />}
            <span
              className={cn(bar, live ? "bg-terminal-fg/80 w-7" : "bg-terminal-muted/45 w-6")}
            />
            {live && <span className={cn(bar, "bg-terminal-muted/50 ml-auto w-2")} />}
            <span
              className={cn(
                "ring-terminal-muted/50 size-[5px] rounded-full ring-1",
                !live && "ml-auto",
              )}
            />
          </div>
          <MiniTerminal live={live} rows={4} />
        </>
      )}
      {view === "terminal" && <MiniTerminal live={live} rows={5} />}
      {view === "ayrintili" && <MiniFooter live={live} />}
    </div>
  );
}

function CardViewPreview({ view }: { view: CardView }) {
  return (
    <div className="bg-background grid h-full grid-cols-2 gap-1.5 p-2.5" aria-hidden>
      <MiniCard view={view} live />
      <MiniCard view={view} live={false} />
    </div>
  );
}

export function CardViewChooser() {
  const t = settingsText.theme.cardView;
  const choice = useCardView();
  return (
    <section className="mt-10" data-card-view-chooser>
      <h2 className="text-[15px] leading-6 font-medium">{t.title}</h2>
      <p className="text-muted-foreground mt-0.5 mb-3 text-[13px] leading-5">{t.lead}</p>
      <div
        role="radiogroup"
        aria-label={t.title}
        className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3"
      >
        {CARD_VIEWS.map((id) => {
          const selected = choice === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-card-view={id}
              onClick={() => selectCardView(id)}
              className={cn(
                "bg-card focus-visible:ring-ring basilir group flex flex-col overflow-hidden rounded-xl border text-left outline-none focus-visible:ring-2",
                selected
                  ? "border-ring ring-ring/30 ring-1"
                  : "border-border hover:border-border-strong",
              )}
            >
              <div className="relative h-28">
                <CardViewPreview view={id} />
              </div>
              <div className="border-border flex items-center gap-3 border-t px-3 py-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[14px] leading-5">
                    {t.names[id]}
                    {id === DEFAULT_CARD_VIEW && (
                      <span className="text-muted-foreground ml-1.5 text-[12px]">{t.default}</span>
                    )}
                  </span>
                  <span className="text-muted-foreground text-[13px] leading-5">{t.hints[id]}</span>
                </span>
                {selected && (
                  <Check className="text-ring size-4 shrink-0" strokeWidth={2} aria-hidden />
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
