// Sayfa içi sekmeler (Toplantı: Bekleyenler | Kararlar, Dosyalar: Teslimler | Referanslar): bağlantı
// tabanlı, sunucu bileşeni; seçim ?sekme= ile taşınır. Başlıkla aynı sütunda, altı çizgili sade şerit.
import Link from "next/link";
import { cn } from "@/lib/utils";

export interface Tab {
  id: string;
  label: string;
  href: string;
}

export function PageTabs({
  sekmeler: tabs,
  aktif: active,
  label,
  wide = false,
}: {
  sekmeler: Tab[];
  aktif: string;
  label: string;
  /** Geniş pano sütunu (max-w-[1680px]); değilse okuma sütunu (max-w-3xl). */
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full shrink-0 px-6 pt-4 mobil:px-4 mobil:pt-3",
        wide ? "max-w-[1680px] px-8" : "max-w-3xl",
      )}
    >
      <nav aria-label={label} className="flex items-center gap-6 border-b mobil:gap-5">
        {tabs.map((s) => {
          const selected = s.id === active;
          return (
            <Link
              key={s.id}
              href={s.href}
              scroll={false}
              aria-current={selected ? "page" : undefined}
              data-sekme={s.id}
              className={cn(
                "relative -mb-px inline-flex h-9 items-center border-b-2 text-[14px] font-medium transition-colors duration-(--sure-hizli) ease-(--ease-out) mobil:h-11",
                "focus-visible:ring-ring/60 rounded-t-sm outline-none focus-visible:ring-2",
                selected
                  ? "border-foreground text-foreground"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {s.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
