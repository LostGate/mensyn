"use client";

// Yazı kutusunun açılır menüleri (+, model, kip): düğmenin üstünde (`yon="asagi"` ile altında) açılan küçük liste. Ok tuşlarıyla
// gezilir, Enter seçer, 1–9 doğrudan o sıradaki öğeyi seçer, Esc ve dışarı tıklama kapatır; kapanınca
// odak düğmeye döner. Gövdeye taşınır (yazı kutusunun kırpmasından ve katman sırasından etkilenmez).
import { Check } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export interface MenuItem {
  id: string;
  etiket: string;
  /** Etiketin altında soluk ikinci satır. */
  aciklama?: string;
  icon?: ReactNode;
  /** Sağda soluk kısayol yazısı (ör. "Ctrl+U"). */
  shortcut?: string;
  selected?: boolean;
  disabled?: boolean;
}

const WIDTH = 288;

export function DropdownMenu({
  acik: open,
  kapat: close,
  anchor,
  alignment = "sol",
  direction = "yukari",
  width = WIDTH,
  baslik: title,
  ogeler: items,
  onSelect,
  etiket: label,
}: {
  acik: boolean;
  kapat: () => void;
  /** Menünün üstüne açıldığı düğme. */
  anchor: RefObject<HTMLElement | null>;
  alignment?: "sol" | "sag";
  /** Varsayılan düğmenin üstüne; "asagi" düğmenin altına açılır (ör. panel başlığındaki seçici). */
  direction?: "yukari" | "asagi";
  width?: number;
  /** Listenin üstünde soluk küçük başlık. */
  baslik?: string;
  ogeler: MenuItem[];
  onSelect: (id: string) => void;
  /** Erişilebilir ad. */
  etiket: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxH: number;
  } | null>(null);
  const firstSecilebilir = () => {
    const selected = items.findIndex((o) => o.selected && !o.disabled);
    return selected >= 0 ? selected : items.findIndex((o) => !o.disabled);
  };
  const [active, setActive] = useState(-1);
  // Her açılışta vurgu seçili öğeden başlar.
  const [previousOpen, setPreviousOpen] = useState(open);
  if (previousOpen !== open) {
    setPreviousOpen(open);
    if (open) setActive(firstSecilebilir());
    else setPlace(null);
  }

  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const sol = alignment === "sol" ? r.left : r.right - width;
      const left = Math.max(8, Math.min(sol, window.innerWidth - width - 8));
      setPlace(
        direction === "asagi"
          ? { left, top: r.bottom + 4, maxH: Math.max(160, window.innerHeight - r.bottom - 16) }
          : { left, bottom: window.innerHeight - r.top + 8, maxH: Math.max(160, r.top - 16) },
      );
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, anchor, alignment, direction, width]);

  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) close();
    };
    window.addEventListener("pointerdown", out);
    return () => window.removeEventListener("pointerdown", out);
  }, [open, close, anchor]);

  // Açılınca odak listeye geçer (ok tuşları çalışsın); kapanınca düğmeye döner.
  useEffect(() => {
    if (open && place) panel.current?.focus({ preventScroll: true });
  }, [open, place]);

  if (!open || !place) return null;

  const select = (i: number) => {
    const o = items[i];
    if (!o || o.disabled) return;
    close();
    anchor.current?.focus({ preventScroll: true });
    onSelect(o.id);
  };
  const step = (direction: 1 | -1) => {
    if (!items.some((o) => !o.disabled)) return;
    let i = active;
    do i = (i + direction + items.length) % items.length;
    while (items[i]!.disabled);
    setActive(i);
  };

  return createPortal(
    <div
      ref={panel}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      data-acilir-menu
      data-yon={direction}
      style={{
        left: place.left,
        top: place.top,
        bottom: place.bottom,
        maxHeight: place.maxH,
        width,
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") step(1);
        else if (e.key === "ArrowUp") step(-1);
        else if (e.key === "Home") setActive(items.findIndex((o) => !o.disabled));
        else if (e.key === "End") setActive(items.findLastIndex((o) => !o.disabled));
        else if (e.key === "Enter" || e.key === " ") select(active);
        else if (e.key === "Escape" || e.key === "Tab") {
          close();
          anchor.current?.focus({ preventScroll: true });
        } else if (/^[1-9]$/.test(e.key)) select(Number(e.key) - 1);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      className="bg-popover border-popover-border shadow-pop s-menu-gir fixed z-50 flex flex-col overflow-y-auto rounded-xl border p-1 font-sans outline-none"
    >
      {title && (
        <div className="text-foreground/70 px-2 pt-1 pb-1 text-[12px] leading-4 font-medium">
          {title}
        </div>
      )}
      {items.map((o, i) => (
        <button
          key={o.id}
          type="button"
          role={o.selected === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={o.selected === undefined ? undefined : o.selected}
          aria-disabled={o.disabled || undefined}
          data-etkin={i === active || undefined}
          tabIndex={-1}
          onPointerMove={() => !o.disabled && setActive(i)}
          onClick={() => select(i)}
          className={cn(
            "flex min-h-8 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[14px] leading-5",
            "data-[etkin]:bg-popover-hover transition-colors duration-(--sure-hizli) ease-out",
            o.disabled ? "cursor-default opacity-50" : "cursor-pointer",
          )}
        >
          {o.icon && (
            <span className="text-foreground-soft flex h-5 w-4 shrink-0 items-center justify-center self-start">
              {o.icon}
            </span>
          )}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-foreground truncate font-medium">{o.etiket}</span>
            {o.aciklama && (
              <span className="text-foreground/70 text-[12px] leading-4">{o.aciklama}</span>
            )}
          </span>
          {o.shortcut && (
            <span className="text-foreground/70 shrink-0 text-[12px] tabular-nums">
              {o.shortcut}
            </span>
          )}
          {o.selected && <Check className="text-foreground size-4 shrink-0" aria-hidden />}
        </button>
      ))}
    </div>,
    document.body,
  );
}
