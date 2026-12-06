"use client";
// Ekip kartının katmanı (#128 düzeltmesi, 2026-12-03): adım listesi ve bağlam dökümü tetikleyicisinin
// yanına bağlı açılır (portal, sabit konum; kartın kenarında kırpılmaz). Kartı ve sayfayı kilitlemez:
// kaydırma ve başka kartlara tıklama sürer. Dört yolla kapanır: dışarı tıklama, Esc, tetikleyiciye
// yeniden tıklama (aç/kapa, tetikleyici kendisi yapar) ve sağ üstteki kapat düğmesi. Aynı anda tek
// katman açık kalır (durum TeamView'da).
import { X } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { teamExtraText } from "@/lib/strings-extra";

/** Kenarlara bırakılan pay ve tetikleyiciyle arası (px). */
const SHARE = 8;
const INTERIM = 6;

interface Position {
  left: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  /** Açılış kökeni (tetikleyici tarafı). */
  origin: string;
}

/** Tetikleyiciye göre konum (saf): altta yer varsa altına, yoksa üstüne; yatayda ekrana sığdırılır. */
export function layerLocation(
  t: { left: number; top: number; bottom: number; width: number },
  screen: { w: number; h: number },
  width: number,
  /** Katmanın içeriğe göre istediği yükseklik (bilinmiyorsa 0). */
  requested: number,
): Position {
  const w = Math.min(width, screen.w - 2 * SHARE);
  const left = Math.max(SHARE, Math.min(t.left, screen.w - w - SHARE));
  const sub = screen.h - t.bottom - INTERIM - SHARE;
  const upper = t.top - INTERIM - SHARE;
  const down = sub >= Math.min(requested || 320, 320) || sub >= upper;
  const ox = Math.max(0, Math.min(w, t.left + t.width / 2 - left));
  return down
    ? { left, top: t.bottom + INTERIM, maxHeight: sub, origin: `${ox}px 0px` }
    : { left, bottom: screen.h - t.top + INTERIM, maxHeight: upper, origin: `${ox}px 100%` };
}

export function CardLayer({
  baslik: title,
  ek: extra,
  trigger,
  width,
  onClose,
  children,
}: {
  baslik: string;
  /** Başlığın yanında sönük bilgi (ör. "son ölçüm 04:38"). */
  ek?: ReactNode;
  /** Katmanın bağlı olduğu düğme (tıklaması aç/kapa yapar; dışarı tıklama sayılmaz). */
  trigger: HTMLElement | null;
  width: number;
  /** `hedef`: dışarı tıklamayla kapandıysa tıklanan öğe (kart aynı tıklamayla terminal açmasın). */
  onClose: (target?: EventTarget | null) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [location, setLocation] = useState<Position | null>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });

  // Konum: açılışta ve kaydırma/boyut değişince (kare başına bir kez) tetikleyiciye göre.
  useLayoutEffect(() => {
    if (!trigger) return;
    let frame = 0;
    const compute = () => {
      frame = 0;
      if (!trigger.isConnected) return close.current();
      const r = trigger.getBoundingClientRect();
      setLocation(
        layerLocation(
          r,
          { w: window.innerWidth, h: window.innerHeight },
          width,
          ref.current?.scrollHeight ?? 0,
        ),
      );
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(compute);
    };
    compute();
    window.addEventListener("resize", request);
    window.addEventListener("scroll", request, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", request);
      window.removeEventListener("scroll", request, true);
    };
  }, [trigger, width]);

  // Dışarı tıklama ve Esc (belge düzeyinde; odak nerede olursa olsun).
  useLayoutEffect(() => {
    const onDown = (e: PointerEvent) => {
      const h = e.target as Node | null;
      if (!h || ref.current?.contains(h) || trigger?.contains(h)) return;
      close.current(e.target);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close.current();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [trigger]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={title}
      data-kart-katmani
      // Portal olayları React ağacında karta kabarır: katman içindeki tıklama/tuş kartı açmasın.
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      style={{
        left: location?.left ?? -9999,
        top: location?.top,
        bottom: location?.bottom,
        width: Math.min(
          width,
          typeof window === "undefined" ? width : window.innerWidth - 16,
        ),
        maxHeight: location?.maxHeight,
        transformOrigin: location?.origin,
        visibility: location ? "visible" : "hidden",
      }}
      className="kart-katman animate-buyu fixed z-40 flex flex-col overflow-hidden rounded-xl bg-terminal-raised text-terminal-fg shadow-[0_12px_32px_rgb(0_0_0/0.45)] ring-1 ring-white/[0.08] ring-inset"
    >
      <div className="flex shrink-0 items-center gap-2 py-2 pr-2 pl-3.5">
        <span className="text-[12px] leading-4 font-medium text-terminal-fg">{title}</span>
        {extra && (
          <span className="min-w-0 truncate text-[12px] leading-4 text-terminal-muted">{extra}</span>
        )}
        <button
          type="button"
          data-katman-kapat
          aria-label={teamExtraText.closeEsc}
          title={teamExtraText.closeEsc}
          onClick={() => close.current()}
          className="basilir ml-auto flex size-7 shrink-0 items-center justify-center rounded-md text-terminal-muted transition-colors duration-(--sure-hizli) ease-out outline-none hover:bg-white/[0.08] hover:text-terminal-fg focus-visible:ring-1 focus-visible:ring-white/25"
        >
          <X className="size-4" strokeWidth={2} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 pb-3">
        {children}
      </div>
    </div>,
    document.body,
  );
}
