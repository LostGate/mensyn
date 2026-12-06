"use client";

// Tam ekran görsel büyüteci: sonuç kartı ve yazma kutusundaki ek önizlemesi ortak kullanır.
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.sohbet.sonuc);

export type MagnifierImage = { ad: string; url: string };

/** Esc, dışına tıklama ya da kapat düğmesi; birden çok görselde oklar (düğme ve klavye). */
export function ImageMagnifier({
  gorseller: images,
  sira: order,
  onOrder,
  onClose,
}: {
  gorseller: MagnifierImage[];
  sira: number;
  onOrder: (n: number) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onOrder((order + 1) % images.length);
      if (e.key === "ArrowLeft") onOrder((order - 1 + images.length) % images.length);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [order, images.length, onOrder, onClose]);
  const g = images[order];
  if (!g) return null;
  // Sohbet listesi dönüşüm/maske taşıdığı için sabit katman body'ye taşınır (yoksa sütuna hapsolur).
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={g.ad}
      onClick={onClose}
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 mobil:p-2 cercevesiz:pt-[calc(var(--guvenli-ust)+1.5rem)]"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- yerel dosya */}
      <img
        src={g.url}
        alt={g.ad}
        onClick={(e) => e.stopPropagation()}
        className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
      />
      <span className="absolute bottom-4 left-1/2 max-w-[calc(100%-2rem)] -translate-x-1/2 truncate rounded-full bg-black/60 px-3 py-1 text-[12px] text-white/90 tabular-nums">
        {g.ad}
        {images.length > 1 ? ` · ${order + 1}/${images.length}` : ""}
      </span>
      <button
        type="button"
        onClick={onClose}
        aria-label={t.kapat}
        className="basilir absolute top-4 right-4 inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 cercevesiz:top-[calc(var(--guvenli-ust)+0.75rem)]"
      >
        <X className="size-5" />
      </button>
      {images.length > 1 &&
        (
          [
            [t.onceki, -1, ChevronLeft, "left-4"],
            [t.sonraki, 1, ChevronRight, "right-4"],
          ] as const
        ).map(([label, direction, Ok, location]) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            onClick={(e) => {
              e.stopPropagation();
              onOrder((order + direction + images.length) % images.length);
            }}
            className={cn(
              "basilir absolute top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20",
              location,
            )}
          >
            <Ok className="size-5" />
          </button>
        ))}
    </div>,
    document.body,
  );
}
