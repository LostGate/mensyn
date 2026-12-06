"use client";

// Kenar çubuğunda seçili öğenin zemini, öğeler arasında kayar (Linear/Vercel kalıbı).
// - Tıklandığı an, sunucu yanıtı beklenmeden tıklanan öğeye kayar (anında tepki).
// - Sayfa değişince kabuk yeniden kurulur: son konum modül değişkeninde kalır, zemin oradan kayar.
// Öğeler sabit yükseklikte (h-8 + gap-0.5), konum sıradan hesaplanır; ilk boyamada da doğru yerde.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Öğe yüksekliği (32 px) + aralık (2 px); Claude Desktop kenar öğesi adımı (ölçüldü). */
export const NAV_STEP = 34;

const lastOrder: Record<string, number> = {};

export function navIndicatorLocation(order: number): string {
  return `translateY(${Math.max(order, 0) * NAV_STEP}px)`;
}

export function NavIndicator({
  grup: group,
  sira: order,
  className,
  scroll,
  anlik: instant = false,
}: {
  grup: string;
  /**
   * Sürükle-bırak sırasında seçili öğenin sırasına eklenen anlık kayma (px). Verildiğinde zemin
   * önceki sayfa konumunu beklemeden doğrudan `sira`ya oturur (öğeyle aynı karede).
   */
  scroll?: number;
  /** true: kayma geçişsiz uygulanır (zemin imleci izleyen öğeyle birlikte taşınır). */
  anlik?: boolean;
  /** Seçili öğenin sırası; -1: seçili yok (zemin son yerinde solar). */
  sira: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  // İlk çizim önceki sayfadaki konumda (varsa); efekt yeni konuma geçirir, geçiş kayar.
  const [status, setStatus] = useState(() => {
    const first = lastOrder[group] ?? order;
    return { yer: Math.max(first, 0), gorunur: first >= 0 };
  });
  const show = (s: number) =>
    setStatus((d) => (s >= 0 ? { yer: s, gorunur: true } : { ...d, gorunur: false }));

  useEffect(() => {
    const frame = requestAnimationFrame(() => show(order));
    lastOrder[group] = order;
    return () => cancelAnimationFrame(frame);
  }, [group, order]);

  useEffect(() => {
    const container = ref.current?.parentElement;
    if (!container) return;
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest<HTMLElement>("[data-nav-sira]");
      if (!a || !container.contains(a)) return;
      const s = Number(a.dataset.navSira);
      lastOrder[group] = s;
      show(s);
    };
    container.addEventListener("click", click);
    return () => container.removeEventListener("click", click);
  }, [group]);

  const place = scroll === undefined ? status.yer : Math.max(order, 0);
  const visible = scroll === undefined ? status.gorunur : order >= 0;
  return (
    <span
      ref={ref}
      aria-hidden
      data-nav-gostergesi={visible ? place : -1}
      className={cn(
        "bg-sidebar-active pointer-events-none absolute top-0 h-8 rounded-lg transition-[transform,opacity] duration-(--sure-orta) ease-out",
        instant && "transition-[opacity]",
        className,
      )}
      style={{
        transform: scroll ? `translateY(${place * NAV_STEP + scroll}px)` : navIndicatorLocation(place),
        opacity: visible ? 1 : 0,
      }}
    />
  );
}
