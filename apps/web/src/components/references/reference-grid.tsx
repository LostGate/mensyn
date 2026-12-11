"use client";
// Referans ızgarası: üstte alan sekmeleri (anında süzer, ?alan= ile bağlantı verilebilir), altta
// kartlar: büyük kapak, alan + tarih, başlık, kullanıcının sözü. Sayfa açıkken diskteki yeni
// referanslar için arada bir sessizce tazelenir (yalnız sekme görünürken).
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AudioLines, ImageOff, Play } from "lucide-react";
import type { Reference } from "@/lib/references";
import { referenceText as t } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  UndoNotification,
  CardDeleteButton,
  DeleteApproval,
  referenceKey,
  useHiddenReferences,
  type ReferenceToDelete,
} from "./delete";

export interface GridItem extends Reference {
  fieldLabel: string;
  coverAddress: string | null;
  dateLabel: string;
}

const REFRESH_MS = 20_000;
// Karta girerken liste konumu (kaydırma + alan sekmesi) saklanır; geri dönünce bir kez geri yüklenir.
const RETURN_KEY = "referans-liste-donus";
const RETURN_LIFETIME_MS = 30 * 60_000;

interface ReturnState {
  y: number;
  alan: string | null;
  zaman: number;
}

function readReturnState(): ReturnState | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as ReturnState;
    return Date.now() - d.zaman < RETURN_LIFETIME_MS ? d : null;
  } catch {
    return null;
  }
}

function Cover({ r }: { r: GridItem }) {
  if (r.kapak && r.coverAddress) {
    if (r.kapak.tur === "video")
      return (
        <>
          <video
            src={`${r.coverAddress}#t=0.5`}
            muted
            playsInline
            preload="metadata"
            className="size-full object-cover"
          />
          <span className="absolute right-2.5 bottom-2.5 flex size-7 items-center justify-center rounded-full bg-black/55 text-white">
            <Play className="size-3.5 fill-current" aria-hidden />
          </span>
        </>
      );
    return (
      // Yerel API dosyası; Next görsel iyileştirmesi gerekmez.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={r.coverAddress}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn(
          "size-full object-cover transition-transform duration-(--sure-yuzey) ease-out group-hover:scale-[1.015]",
          // Ekran görüntüsünün üstü (başlık, menü) görünsün
          r.alan === "arayuz" && "object-top",
        )}
      />
    );
  }
  const Icon = r.medya.some((m) => m.tur === "ses") ? AudioLines : ImageOff;
  return (
    <span className="text-subtle-foreground flex size-full flex-col items-center justify-center gap-2 text-xs">
      <Icon className="size-6" strokeWidth={1.5} aria-hidden />
      {r.medya.some((m) => m.tur === "ses") ? t.ses : t.noImage}
    </span>
  );
}

export function ReferenceGrid({
  ogeler: items,
  fields,
  initialArea,
}: {
  ogeler: GridItem[];
  fields: { alan: string; etiket: string; sayi: number }[];
  initialArea: string | null;
}) {
  const router = useRouter();
  const hidden = useHiddenReferences();
  const [deletable, setToDelete] = useState<ReferenceToDelete | null>(null);
  const [field, setField] = useState<string | null>(
    initialArea && fields.some((a) => a.alan === initialArea) ? initialArea : null,
  );

  const select = (a: string | null) => {
    setField(a);
    const url = new URL(window.location.href);
    if (a) url.searchParams.set("alan", a);
    else url.searchParams.delete("alan");
    window.history.replaceState(null, "", url);
  };

  const root = useRef<HTMLDivElement>(null);
  const scroller = () => root.current?.closest("main") ?? null;

  useLayoutEffect(() => {
    const d = readReturnState();
    if (!d) return;
    // Bağlantıda ?alan= yoksa (geri düğmesi) dönülen sekme seçilir; açık ?alan= her zaman kazanır.
    const frame = requestAnimationFrame(() => {
      try {
        sessionStorage.removeItem(RETURN_KEY);
      } catch {}
      if (!initialArea && d.alan && fields.some((a) => a.alan === d.alan)) select(d.alan);
      // Sekme değiştiyse yeni ızgara bir sonraki karede yerleşir; kaydırma ondan sonra.
      requestAnimationFrame(() => {
        const m = scroller();
        if (m) m.scrollTop = d.y;
      });
    });
    return () => cancelAnimationFrame(frame);
    // Yalnız ilk açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveReturnState = () => {
    try {
      const d: ReturnState = { y: scroller()?.scrollTop ?? 0, alan: field, zaman: Date.now() };
      sessionStorage.setItem(RETURN_KEY, JSON.stringify(d));
    } catch {}
  };

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [router]);

  const deleteApproval = (
    <>
      <DeleteApproval
        hedef={deletable}
        onClose={() => setToDelete(null)}
        onDeleted={() => router.refresh()}
      />
      <UndoNotification />
    </>
  );
  const remaining = items.filter((o) => !hidden.has(referenceKey(o)));

  if (!remaining.length)
    return (
      <div className="border-panel-line flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-20 text-center">
        <span className="bg-muted text-muted-foreground mb-1 flex size-10 items-center justify-center rounded-full">
          <ImageOff className="size-5" strokeWidth={1.5} aria-hidden />
        </span>
        <p className="text-[14px] font-medium">{t.emptyTitle}</p>
        <p className="text-muted-foreground max-w-sm text-[13px] leading-relaxed">{t.emptyHint}</p>
        {deleteApproval}
      </div>
    );

  const visible = field ? remaining.filter((o) => o.alan === field) : remaining;
  const number = (a: string) => remaining.filter((o) => o.alan === a).length;
  const tabs = [
    { alan: null, etiket: t.tumu, sayi: remaining.length },
    ...fields
      .map((a) => ({ ...a, sayi: number(a.alan) }))
      .filter((a) => a.sayi || a.alan === field),
  ];

  return (
    <div ref={root} className="flex flex-col gap-5">
      <div
        role="tablist"
        aria-label={t.filter}
        // Sayfa kaydırılınca alan sekmeleri ince bir şerit olarak üstte kalır (zemin sayfa zemini).
        className="bg-panel-bg sticky top-0 z-10 -mx-1 -my-3 flex gap-1 overflow-x-auto px-1 py-3 [scrollbar-width:none]"
      >
        {tabs.map((s) => {
          const selected = field === s.alan;
          return (
            <button
              key={s.alan ?? "tumu"}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => select(s.alan)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-[background-color,color,transform] duration-(--sure-hizli) ease-out active:scale-[0.97]",
                selected
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {s.etiket}
              <span
                className={cn("tabular-nums", selected ? "opacity-60" : "text-subtle-foreground")}
              >
                {s.sayi}
              </span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <p className="text-muted-foreground py-16 text-center text-[13px]">{t.fieldEmpty}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4">
          {visible.map((r) => (
            <li key={`${r.alan}/${r.konu}`} className="group/kart relative min-w-0">
              <Link
                href={`/referanslar/${encodeURIComponent(r.alan)}/${encodeURIComponent(r.konu)}`}
                onClick={saveReturnState}
                className="group border-panel-line bg-panel-card shadow-panel flex h-full flex-col overflow-hidden rounded-xl border transition-[border-color,transform] duration-(--sure-hizli) ease-out hover:border-[color-mix(in_oklab,var(--foreground)_22%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.99]"
              >
                <span className="bg-muted/60 relative block aspect-[16/10] overflow-hidden border-b border-[var(--panel-line)]">
                  <Cover r={r} />
                  {r.medya.length > 1 && (
                    <span className="absolute top-2.5 right-2.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums">
                      {t.medya(r.medya.length)}
                    </span>
                  )}
                </span>
                <span className="flex flex-1 flex-col gap-1.5 px-4 pt-3 pb-4">
                  <span className="text-subtle-foreground flex items-center gap-2 text-[12px]">
                    <span className="font-semibold">{r.fieldLabel}</span>
                    <span aria-hidden>·</span>
                    <span className="tabular-nums">{r.dateLabel}</span>
                  </span>
                  <span className="text-foreground line-clamp-2 text-[14px] leading-snug font-semibold tracking-tight">
                    {r.baslik}
                  </span>
                  {(r.soz || r.ozet || r.aciklama) && (
                    <span className="text-muted-foreground line-clamp-3 text-[13px] leading-relaxed">
                      {r.soz ? `“${r.soz}”` : (r.ozet ?? r.aciklama)}
                    </span>
                  )}
                </span>
              </Link>
              <CardDeleteButton
                baslik={r.baslik}
                onClick={() => setToDelete({ alan: r.alan, konu: r.konu, baslik: r.baslik })}
                className="absolute top-2.5 left-2.5"
              />
            </li>
          ))}
        </ul>
      )}
      {deleteApproval}
    </div>
  );
}
