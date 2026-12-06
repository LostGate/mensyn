"use client";
// Ajan yüzü: ekip kartının ortasındaki canlı karakter (kendi tasarımımız). Çizim ve hareket
// face-engine.ts'te (canvas, yay fiziği): hâller arasında gözler, renk ve gövde akarak geçer. Başın sol
// üstündeki rozet simgesi işi (okuma, düzenleme, test, render…), gözler işin nasıl yapıldığını
// gösterir; durumlar ve renk aileleri face-state.ts'te. İş bitince mutlu gözler ve kıvılcımlarla sıçrar.
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { DONE_MS, transition, type FaceStatus } from "./face-state";
import { startFace3B } from "./face-3d";
import type { FaceEngine } from "./face-engine";

/** Yüz hâlini zamanlar: iş bitip boşa düşünce BITTI_MS boyunca "bitti". */
export function useAgentFace(target: FaceStatus): FaceStatus {
  const [visible, setVisible] = useState<FaceStatus>(target);
  const previous = useRef<FaceStatus>(target);
  useEffect(() => {
    const newValue = transition(previous.current, target);
    previous.current = target;
    // Dış sistemden (ekip etkinliği) gelen hâli yansıt; "bitti" süreyle söner.
    setVisible(newValue);
    if (newValue !== "bitti") return;
    const t = setTimeout(() => setVisible(previous.current), DONE_MS);
    return () => clearTimeout(t);
  }, [target]);
  return visible;
}

/** Örtü (sesli mod perdesi, büyüyen kart) tam kapanınca yüz durur; açılırken hemen sürer. */
const IDLE_DELAY_MS = 600;

export function AgentFace({
  durum: status,
  sira: order = 0,
  idle = false,
  className,
}: {
  durum: FaceStatus;
  /** Ekipteki sıra: göz kırpma ve bakış zamanları kişiden kişiye farklı. */
  sira?: number;
  /** Yüz bir örtünün arkasında (görünmüyor): çizim bekletilir. */
  idle?: boolean;
  /** Boyut CSS ile (tuval kutuyu doldurur). */
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<FaceEngine | null>(null);
  const first = useRef(status);

  useEffect(() => {
    if (!canvas.current) return;
    const m = startFace3B(canvas.current, first.current, order + 1);
    engine.current = m;
    return () => {
      m.stop();
      engine.current = null;
    };
  }, [order]);

  useEffect(() => {
    engine.current?.durum(status);
  }, [status]);

  // Ekran dışındaki ya da örtü arkasındaki yüz çizilmez (kare saati ondan boşalır).
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => {
    const el = canvas.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([g]) => setOnScreen(g?.isIntersecting ?? true));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const m = engine.current;
    if (!m) return;
    if (!onScreen) return m.wait(true);
    if (!idle) return m.wait(false);
    const z = window.setTimeout(() => m.wait(true), IDLE_DELAY_MS);
    return () => window.clearTimeout(z);
  }, [idle, onScreen, order]);

  return (
    <canvas ref={canvas} data-ajan-yuzu={status} className={cn("block", className)} aria-hidden />
  );
}
