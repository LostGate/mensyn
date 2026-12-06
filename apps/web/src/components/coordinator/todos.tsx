"use client";

// Koordinatörün yapılacaklar listesi: yazma kutusunun üstünde kompakt, canlı liste (Claude Desktop
// ölçüldü: olcum.md "Yapılacaklar kartı"). Bekliyor kesikli daire, sürüyor dönen yay + "…yapıyor"
// metni, bitti dolu gri daire + onay ve soluk yazı (üstü çizilmez). Katlanınca yalnız süren madde görünür; katlama tercihi cihazda kalır.
import type { ChatTodo } from "@workspace/shared";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MOBILE_QUERY } from "@/lib/use-mobile";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { paddingCropping } from "@/lib/motion";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.sohbet.yapilacaklar);
const COLLAPSED_KEY = "sohbet-yapilacaklar-katli";

function readCollapsed(): boolean {
  try {
    const record = localStorage.getItem(COLLAPSED_KEY);
    // Tercih yokken telefonda katlı başlar (ekran sohbete kalsın, süren madde başlıkta görünür).
    if (record === null) return window.matchMedia(MOBILE_QUERY).matches;
    return record === "1";
  } catch {
    return false;
  }
}

export function StatusMarker({ durum: status }: { durum: ChatTodo["status"] }) {
  if (status === "bitti") {
    return (
      <span className="bg-muted-foreground text-background inline-flex size-4 shrink-0 items-center justify-center rounded-full transition-colors duration-(--sure-orta)">
        <Check className="size-2.5" strokeWidth={3.25} aria-hidden />
      </span>
    );
  }
  if (status === "suruyor") {
    return (
      <span
        className="relative inline-flex size-4 shrink-0 items-center justify-center"
        aria-hidden
      >
        <span className="border-border-strong absolute inset-0 rounded-full border-[1.5px]" />
        <span className="border-t-foreground absolute inset-0 animate-spin rounded-full border-[1.5px] border-transparent [animation-duration:900ms] motion-reduce:animate-none" />
      </span>
    );
  }
  return (
    <span
      className="border-muted-foreground inline-flex size-4 shrink-0 rounded-full border-[1.5px] border-dashed"
      aria-hidden
    />
  );
}

export function Entry({ y }: { y: ChatTodo }) {
  const text = y.status === "suruyor" && y.activeText ? y.activeText : y.text;
  return (
    <li
      data-yapilacak={y.status}
      className="flex min-h-7 items-start gap-2 py-1 text-[13px] leading-5"
    >
      <span className="flex h-5 items-center">
        <StatusMarker durum={y.status} />
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 break-words transition-colors duration-(--sure-orta)",
          y.status === "bitti" && "text-muted-foreground",
          y.status === "suruyor" && "text-foreground font-medium",
          y.status === "bekliyor" && "text-foreground-soft",
        )}
      >
        {text}
      </span>
    </li>
  );
}

/** Liste boşsa, ya da hepsi bitip koordinatör durduysa görünmez. */
export function todosVisible(list: ChatTodo[], running: boolean): boolean {
  if (list.length === 0) return false;
  return running || list.some((y) => y.status !== "bitti");
}

export function Todos({
  liste: list,
  calisiyor: running,
  compact = false,
}: {
  liste: ChatTodo[];
  calisiyor: boolean;
  /** Soru kartı cevap beklerken yer açmak için yalnız başlık satırı (süren madde başlıkta). */
  compact?: boolean;
}) {
  // Liste yalnız ws verisiyle (istemcide) dolar: sunucu çiziminde görünmez, uyuşmazlık olmaz.
  const [collapsed, setCollapsed] = useState(() => typeof window !== "undefined" && readCollapsed());
  // Liste dar kaldığında (iş paneli de açık, kısa ekran) iç kaydırma süren adıma gelir: görünen satır
  // listenin başı değil, şu an yapılan iştir. Liste boyu değişince (panel açılıp kapanınca) yinelenir.
  const listRef = useRef<HTMLUListElement>(null);
  const ongoingId = list.find((y) => y.status === "suruyor")?.id ?? null;
  useEffect(() => {
    const ul = listRef.current;
    if (!ul) return;
    const get = () => {
      const li = ul.querySelector<HTMLElement>('[data-yapilacak="suruyor"]');
      if (!li || ul.scrollHeight <= ul.clientHeight) return;
      ul.scrollTop = li.offsetTop;
    };
    get();
    const ro = new ResizeObserver(get);
    ro.observe(ul);
    return () => ro.disconnect();
  }, [ongoingId, collapsed, compact]);
  if (!todosVisible(list, running)) return null;

  const finished = list.filter((y) => y.status === "bitti").length;
  const ongoing = list.find((y) => y.status === "suruyor");
  const visible = compact ? [] : collapsed ? (ongoing ? [ongoing] : []) : list;
  const change = () => {
    const newValue = !collapsed;
    setCollapsed(newValue);
    try {
      localStorage.setItem(COLLAPSED_KEY, newValue ? "1" : "0");
    } catch {
      // gizli pencere: tercih yalnız bu oturumda
    }
  };

  return (
    <section
      aria-label={t.baslik}
      data-yapilacaklar
      className="bg-card shadow-composer animate-rozet relative z-10 mb-2 rounded-xl border font-sans"
    >
      {/* Sohbetin bu kutuya doğru solması (yazma kutusunun solgusu bu kutunun altında kalır). */}
      <span
        aria-hidden
        className="from-background pointer-events-none absolute inset-x-0 bottom-[calc(100%+1px)] h-7 bg-linear-to-t to-transparent [[data-is-kutusu]:has([data-is-listeleri])~[data-yapilacaklar]>&]:hidden"
      />
      <button
        type="button"
        onClick={change}
        aria-expanded={!collapsed}
        className="text-muted-foreground hover:text-foreground focus-visible:ring-brand/40 flex h-9 w-full items-center gap-2 rounded-xl px-3 text-[13px] font-medium outline-none focus-visible:ring-2"
      >
        <span className="text-foreground-soft shrink-0">{t.baslik}</span>
        <span className="tabular-nums">
          {finished}/{list.length}
        </span>
        <span className="bg-border relative ml-1 h-1 w-16 overflow-hidden rounded-full" aria-hidden>
          <span
            className="bg-muted-foreground absolute inset-0 transition-[clip-path] duration-(--sure-yuzey) ease-out"
            style={{ clipPath: paddingCropping((finished / list.length) * 100) }}
          />
        </span>
        {compact && ongoing && (
          <span className="text-muted-foreground min-w-0 truncate font-normal">
            {ongoing.activeText ?? ongoing.text}
          </span>
        )}
        <ChevronDown
          className={cn(
            "ml-auto size-3.5 transition-transform duration-(--sure-orta) ease-out",
            collapsed && "-rotate-90",
          )}
          aria-hidden
        />
      </button>
      {visible.length > 0 && (
        <ul
          ref={listRef}
          className="relative max-h-[11.5rem] overflow-y-auto px-3 pb-2 mobil:max-h-[8.5rem]"
        >
          {visible.map((y) => (
            <Entry key={y.id} y={y} />
          ))}
        </ul>
      )}
    </section>
  );
}
