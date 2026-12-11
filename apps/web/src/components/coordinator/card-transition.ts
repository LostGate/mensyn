"use client";

// Sesli mod kartının yazma kutusundan açılıp kapanması; kare başına düzen/çizim yok (yalnız translate,
// opacity). Kart yerini bir kerede alır; kutunun yukarı büyümesini kayan zemin, kart içeriğini aynı
// miktarda kayan iç katman gösterir (ikisi de --kart-kay değişkenini izler). Geçiş boyunca yazma kutusu
// sarmalının -H üst boşluğu sohbetin yüksekliğini sabit tutar; kapanışta en alta kaydırılmış sohbet
// kenarla birlikte iner (FLIP). Kesilirse CSS geçişi bulunduğu yerden geri döner.
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { CURVE } from "@/lib/motion";

export type CardPhase = "kapali" | "aciliyor" | "acik" | "kapaniyor";

/** Açılış/kapanış süresi (ms); bitiş transitionend ile, bu süre yedek zamanlayıcıdır. */
export const CARD_TRANSITION_MS = 340;

interface Targets {
  /** Yazma kutusu: --kart-kay / --kart-op burada tanımlanır. */
  boxRef: RefObject<HTMLElement | null>;
  /** Yazma kutusunun dış sarmalı (sohbetle kardeş): geçişte negatif üst boşluk alır. */
  wrapperRef: RefObject<HTMLElement | null>;
  /** Kartın sabit kırpma kutusu: yüksekliği H. */
  cardRef: RefObject<HTMLElement | null>;
  /** Sohbetin kaydırma kutusu: çocukları FLIP ile kayar. */
  scrollRef: RefObject<HTMLElement | null>;
}

export function useCardTransition(
  open: boolean,
  immediately: boolean,
  { boxRef, wrapperRef, cardRef, scrollRef }: Targets,
) {
  const [phase, setPhase] = useState<CardPhase>("kapali");
  const previous = useRef<CardPhase>("kapali");
  const drift = useRef(0);
  let target = phase;
  if (open && (phase === "kapali" || phase === "kapaniyor")) target = "aciliyor";
  else if (!open && (phase === "acik" || phase === "aciliyor"))
    target = immediately ? "kapali" : "kapaniyor";
  else if (!open && immediately && phase === "kapaniyor") target = "kapali";
  if (target !== phase) setPhase(target);

  const finish = () =>
    setPhase((f) => (f === "aciliyor" ? "acik" : f === "kapaniyor" ? "kapali" : f));

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = phase;
    const box = boxRef.current;
    const wrapper = wrapperRef.current;
    const scrolling = scrollRef.current;
    if (!box || !wrapper) return;
    const children = () => (scrolling ? (Array.from(scrolling.children) as HTMLElement[]) : []);
    const scroll = (y: number, transitional: boolean) => {
      for (const c of children()) {
        c.style.transition = transitional
          ? `translate ${CARD_TRANSITION_MS}ms ${CURVE.drawer}`
          : "none";
        c.style.translate = y ? `0 ${y}px` : "";
      }
    };
    const set = (pan: number) => {
      box.style.setProperty("--kart-kay", `${pan}px`);
      box.style.setProperty("--kart-op", pan ? "0" : "1");
    };

    if (phase === "aciliyor") {
      if (before === "kapali") {
        const load = cardRef.current?.offsetHeight ?? 0;
        wrapper.style.marginTop = `${-load}px`;
        // Başlangıç: zemin ve içerik eski üst kenarda; zorunlu stil hesabı sonra hedefe geçiş.
        box.dataset.anlik = "";
        set(load);
        void getComputedStyle(box).getPropertyValue("--kart-kay");
        void box.offsetHeight;
        delete box.dataset.anlik;
      } else if (drift.current) {
        scroll(-drift.current, true);
      }
      set(0);
    } else if (phase === "kapaniyor") {
      if (before === "acik") {
        const load = cardRef.current?.offsetHeight ?? 0;
        const upper = scrolling?.scrollTop ?? 0;
        wrapper.style.marginTop = `${-load}px`;
        // Sohbet uzayınca en alttaysa tarayıcı kaydırmayı geri çeker; içerik yerinde kalıp kenarla iner.
        const d = upper - (scrolling?.scrollTop ?? 0);
        drift.current = d;
        if (d) {
          scroll(-d, false);
          void scrolling?.offsetHeight;
          scroll(0, true);
        }
        box.dataset.anlik = "";
        set(0);
        void box.offsetHeight;
        delete box.dataset.anlik;
        set(load);
      } else {
        // Açılırken kesildi: sarmal boşluğu yerinde, kenar bulunduğu yerden geri iner.
        set(cardRef.current?.offsetHeight ?? 0);
      }
    } else {
      wrapper.style.marginTop = "";
      if (phase === "acik" && drift.current && scrolling) {
        scroll(0, false);
        scrolling.scrollTop += drift.current;
      } else if (drift.current) {
        scroll(0, false);
      }
      drift.current = 0;
      box.style.removeProperty("--kart-kay");
      box.style.removeProperty("--kart-op");
    }
    if (phase !== "aciliyor" && phase !== "kapaniyor") return;
    // Yedek: geçiş hiç başlamazsa (yükseklik 0) ya da transitionend kaçarsa.
    const z = window.setTimeout(finish, CARD_TRANSITION_MS + 120);
    return () => window.clearTimeout(z);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  return { phase, finish, transition: phase === "aciliyor" || phase === "kapaniyor" };
}
