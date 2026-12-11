"use client";
// Onay kartı önizlemesi (2026-10-10): büyük görsel/video, varsa önce/sonra yan yana, birden çok görselde
// küçük resim şeridi; tıklayınca tam ekran (ok tuşları, Esc). Direktör kararını görerek versin diye
// görseller küçük bir kolaja sıkıştırılmaz.
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { shellExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.onaylar);

export interface GalleryItem {
  src: string;
  tur: "gorsel" | "video";
  etiket?: string;
}

function Media({
  oge: item,
  alt: sub,
  className,
  check = true,
}: {
  oge: GalleryItem;
  alt: string;
  className?: string;
  check?: boolean;
}) {
  if (item.tur === "video") {
    return <video src={item.src} controls={check} className={cn("object-contain", className)} />;
  }
  // Önizleme dosyası API'den gelir (yerel, Next görsel iyileştirmesi gerekmez)
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={item.src} alt={sub} className={cn("object-contain", className)} />;
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <span className="bg-card/90 text-foreground absolute top-3 left-3 rounded-md border px-2 py-1 text-xs font-medium">
      {children}
    </span>
  );
}

function EnlargeButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="basilir bg-card/90 text-foreground hover:bg-card absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
    >
      <Maximize2 className="size-3.5" aria-hidden />
      {t.fullScreen}
    </button>
  );
}

export function ApprovalGallery({
  baslik: title,
  once: before,
  ogeler: items,
}: {
  baslik: string;
  once: GalleryItem | null;
  ogeler: GalleryItem[];
}) {
  // Tam ekranda gezilecek liste: önce (varsa) + ana + ekler.
  const all = before ? [{ ...before, etiket: t.once }, ...items] : items;
  const [selected, setSelected] = useState(0);
  const [full, setFull] = useState<number | null>(null);
  // Önce/sonra: varsayılan "sonra" (onaylanacak hâl); iki hâl arasında geçmek küçük farkı da gösterir.
  const [view, setView] = useState<"once" | "sonra" | "yanyana">("sonra");

  const scroll = useCallback(
    (d: number) => setFull((i) => (i === null ? i : (i + d + all.length) % all.length)),
    [all.length],
  );

  useEffect(() => {
    if (full === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(null);
      else if (e.key === "ArrowRight") scroll(1);
      else if (e.key === "ArrowLeft") scroll(-1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [full, scroll]);

  if (!all.length) return null;
  const main = items[selected] ?? items[0];
  // Önce görseli yalnız ana önizlemeyle karşılaştırılır.
  const compare = !!before && selected === 0;
  const fullIndex = (item: "once" | "sonra") =>
    before ? (item === "once" ? 0 : 1 + selected) : selected;
  const box =
    "bg-muted/40 relative flex items-center justify-center overflow-hidden rounded-lg border";

  return (
    <div className="flex flex-col gap-3" data-testid="onay-galeri">
      {compare && (
        <div className="bg-muted inline-flex self-start rounded-lg p-0.5" role="radiogroup">
          {(["once", "sonra", "yanyana"] as const).map((g) => (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={view === g}
              onClick={() => setView(g)}
              className={cn(
                "basilir rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors",
                view === g
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {g === "once" ? t.once : g === "sonra" ? t.later : t.sideBySide}
            </button>
          ))}
        </div>
      )}
      {compare && before && main && view === "yanyana" ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {[
            { oge: before, etiket: t.once, i: fullIndex("once") },
            { oge: main, etiket: t.later, i: fullIndex("sonra") },
          ].map(({ oge: item, etiket: label, i }) => (
            <div key={label} className={box}>
              <Media oge={item} alt={`${title} — ${label}`} className="max-h-[60dvh] w-full" />
              <Label>{label}</Label>
              <EnlargeButton onClick={() => setFull(i)} />
            </div>
          ))}
        </div>
      ) : (
        main && (
          <div className={box}>
            {compare && before && view === "once" ? (
              <Media oge={before} alt={`${title} — ${t.once}`} className="max-h-[70dvh] w-full" />
            ) : (
              <Media oge={main} alt={title} className="max-h-[70dvh] w-full" />
            )}
            {compare ? (
              <Label>{view === "once" ? t.once : t.later}</Label>
            ) : (
              items.length > 1 && <Label>{t.gorsel(selected, items.length)}</Label>
            )}
            <EnlargeButton
              onClick={() => setFull(compare && view === "once" ? 0 : fullIndex("sonra"))}
            />
          </div>
        )
      )}

      {items.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
          {items.map((o, i) => (
            <button
              key={o.src}
              type="button"
              role="tab"
              aria-selected={i === selected}
              aria-label={t.gorsel(i, items.length)}
              onClick={() => setSelected(i)}
              className={cn(
                "bg-muted/40 h-20 w-32 shrink-0 overflow-hidden rounded-md border-2 transition-colors",
                i === selected ? "border-foreground" : "border-transparent hover:border-border",
              )}
            >
              <Media oge={o} alt="" check={false} className="h-full w-full" />
            </button>
          ))}
        </div>
      )}

      {full !== null && all[full] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-tam-ekran
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-6 cercevesiz:pt-[calc(var(--guvenli-ust)+1.5rem)]"
          onClick={() => setFull(null)}
        >
          <div
            className="relative flex h-full w-full items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <Media oge={all[full]} alt={title} className="max-h-full max-w-full" />
            {all[full].etiket && <Label>{all[full].etiket}</Label>}
          </div>
          <button
            type="button"
            onClick={() => setFull(null)}
            aria-label={t.kapat}
            className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 cercevesiz:top-[calc(var(--guvenli-ust)+0.75rem)]"
          >
            <X className="size-5" />
          </button>
          {all.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scroll(-1);
                }}
                aria-label={shellExtraText.onceki}
                className="absolute left-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
              >
                <ChevronLeft className="size-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scroll(1);
                }}
                aria-label={shellExtraText.sonraki}
                className="absolute right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
              >
                <ChevronRight className="size-6" />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
