"use client";

// Sayfa kaydırmasıyla çalışan Dosyalar düzeni için iki küçük ölçüm: yapışkan şeridin yüksekliği ve
// yapışkan önizleme panelinin ekranın görünür altına kadar uzanan yüksekliği.
import { type RefObject, useLayoutEffect, useState } from "react";
import { findScroller } from "./virtual-list-view";

/** Öğenin dış yüksekliği (değişince güncellenir). */
export function useHeight(ref: RefObject<HTMLElement | null>): number {
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setH(Math.round(el.getBoundingClientRect().height));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return h;
}

/** Yatay kayan şeritte taşma yönleri: kenar soluğu (maske) bunlara göre çizilir. */
export function overflowMask(sol: boolean, right: boolean): string | undefined {
  if (!sol && !right) return undefined;
  const a = sol ? "transparent, #000 32px" : "#000";
  const b = right ? "#000 calc(100% - 32px), transparent" : "#000";
  return `linear-gradient(to right, ${a}, ${b})`;
}

/**
 * Tek satırda yatay kayan şerit (proje çipleri): taşan yönleri bildirir, dikey tekerleği şerit
 * kayabildiği sürece yataya çevirir (uçta sayfa kaydırması sürer), seçili öğeyi görünür tutar.
 */
export function useHorizontalScroll(
  ref: RefObject<HTMLElement | null>,
  selectedKey: unknown,
): { sol: boolean; sag: boolean } {
  const [overflow, setOverflow] = useState({ sol: false, sag: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const sol = el.scrollLeft > 1;
      const right = max - el.scrollLeft > 1;
      setOverflow((t) => (t.sol === sol && t.sag === right ? t : { sol, sag: right }));
    };
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const target = Math.min(max, Math.max(0, el.scrollLeft + e.deltaY));
      if (target === el.scrollLeft) return;
      e.preventDefault();
      el.scrollLeft = target;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
      el.removeEventListener("wheel", wheel);
    };
  }, [ref]);
  // Seçili çip şeridin görünmeyen kısmındaysa (ör. ?proje= ile açılış) yalnız şerit kaydırılır.
  useLayoutEffect(() => {
    const el = ref.current;
    const selected = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !selected) return;
    const sol = selected.offsetLeft - el.offsetLeft;
    if (sol < el.scrollLeft) el.scrollLeft = sol - 24;
    else if (sol + selected.offsetWidth > el.scrollLeft + el.clientWidth)
      el.scrollLeft = sol + selected.offsetWidth - el.clientWidth + 24;
  }, [ref, selectedKey]);
  return overflow;
}

/**
 * Yapışkan panelin yüksekliği: üst kenarından kaydırıcının görünür altına kadar (alt boşluk hariç).
 * Değer `yaz` öğesinin `--panel-h` değişkenine yazılır (panel ve kardeşi ayırıcı birlikte kullanır);
 * kaydırırken React yeniden çizilmez.
 */
export function useVisibleHeight(
  ref: RefObject<HTMLElement | null>,
  write: RefObject<HTMLElement | null>,
  active: boolean,
  bottomGap = 16,
) {
  useLayoutEffect(() => {
    const el = ref.current;
    const targetEl = write.current;
    if (!active || !el || !targetEl) return;
    const k = findScroller(el);
    const doc = k === document.scrollingElement;
    const target: HTMLElement | Window = doc ? window : k;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const sub = doc ? window.innerHeight : k.getBoundingClientRect().bottom;
      const h = Math.max(240, sub - el.getBoundingClientRect().top - bottomGap);
      targetEl.style.setProperty("--panel-h", `${Math.round(h)}px`);
    };
    const request = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    const ro = new ResizeObserver(request);
    if (!doc) ro.observe(k);
    target.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", request);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      target.removeEventListener("scroll", request);
      window.removeEventListener("resize", request);
    };
  }, [ref, write, active, bottomGap]);
}
