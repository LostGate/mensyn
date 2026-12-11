"use client";
// Ortak kare saati: ajan yüzleri ve kart göstergeleri aynı karede, saniyede ~60 kez güncellenir.
// Yüksek tazeleme hızlı ekranda (ör. 179 Hz) her sürekli CSS animasyonu pencereyi her tazelemede
// yeniden birleştirtir (boşta ~1,9 çekirdek). Hepsi tek saate bağlanınca pencere saniyede ~60 kare
// üretir, ara tazelemeler boş geçer. Sayfa görünmezken saat durur.
import { useEffect, type RefObject } from "react";

/** Hedef kare süresi (ms). */
export const FRAME_MS = 1000 / 60;

type Subscriber = (now: number) => void;

const subscribers = new Set<Subscriber>();
let request = 0;
let previous = 0;
let accumulation = 0;

/**
 * Bu tazelemede kare çizilsin mi: biriken süre bir kareyi doldurunca evet. 179 Hz'de her 3., 144 Hz'de
 * 2–3 tazelemede bir, 60 Hz'de her tazelemede çizer; ortalama 60/sn. (Saf; test için dışarıda.)
 */
export function frameOrder(
  accumulation: number,
  elapsed: number,
): { draw: boolean; accumulation: number } {
  const b = accumulation + elapsed;
  if (b < FRAME_MS - 1) return { draw: false, accumulation: b };
  return { draw: true, accumulation: Math.min(b - FRAME_MS, FRAME_MS) };
}

function tick(now: number) {
  request = requestAnimationFrame(tick);
  const s = frameOrder(accumulation, previous ? now - previous : FRAME_MS);
  previous = now;
  accumulation = s.accumulation;
  if (!s.draw) return;
  for (const a of subscribers) a(now);
}

function start() {
  if (request || !subscribers.size || document.hidden) return;
  previous = 0;
  accumulation = 0;
  request = requestAnimationFrame(tick);
}

function stop() {
  cancelAnimationFrame(request);
  request = 0;
}

let visibilityBeingListened = false;

/** Kare saatine bağlı abone sayısı (test ve ölçüm: boştaki kart abone olmamalı). */
export function frameSubscriberCount(): number {
  return subscribers.size;
}

/** Her karede çağrılır; dönen işlev aboneliği bırakır. */
export function subscribeToFrame(a: Subscriber): () => void {
  if (!visibilityBeingListened) {
    visibilityBeingListened = true;
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  }
  subscribers.add(a);
  start();
  return () => {
    subscribers.delete(a);
    if (!subscribers.size) stop();
  };
}

/** CSS cubic-bezier(x1, y1, x2, y2) zamanlama işlevi. */
export function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const axis = (t: number, a: number, b: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 24; i++) {
      const v = axis(t, x1, x2);
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return axis(t, y1, y2);
  };
}

/**
 * Bir elemanın sürekli animasyonunu kare saatine bağlar: `ciz(el, sn)` takıldığı andan beri geçen
 * saniyeyle her karede çağrılır (CSS animasyonu gibi eleman göründüğü anda başlar). Az hareket
 * tercihinde çağrılmaz; eleman CSS'teki durgun hâliyle kalır. `faz` (sn) döngüyü ileri kaydırır:
 * yan yana kartların aynı göstergesi aynı anda atmasın diye kart sırasından verilir.
 */
export function useFrameAnimation<T extends HTMLElement>(
  ref: RefObject<T | null>,
  draw: (el: T, seconds: number) => void,
  active = true,
  phase = 0,
): void {
  useEffect(() => {
    const el = ref.current;
    if (!el || !active || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    draw(el, phase);
    const release = subscribeToFrame((now) => draw(el, phase + Math.max(0, now - start) / 1000));
    return () => {
      release();
      el.style.removeProperty("transform");
      el.style.removeProperty("opacity");
    };
    // ciz modül düzeyinde sabit işlevlerdir (aşağıdaki gösterge çizimleri).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, active, phase]);
}

/** Kart sırasına göre döngü kayması (sn): altı kartın ışığı ve nabzı aynı anda atmaz. */
export const CARD_PHASE_SECONDS = 0.37;
export function cardPhase(order: number): number {
  return order * CARD_PHASE_SECONDS;
}

// Kart göstergelerinin çizimleri: eski CSS animasyonlarının birebir karşılığı (süre, eğri, değerler).

const PING_CURVE = bezier(0, 0, 0.2, 1);
const PULSE_CURVE = bezier(0.4, 0, 0.6, 1);
const LINE_CURVE = bezier(0.77, 0, 0.175, 1); // --ease-in-out

/** Tailwind animate-ping, 1,8 sn: %75'e kadar 1→2 kat büyür ve söner, sonra bekler. */
export function drawPing(el: HTMLElement, seconds: number): void {
  const p = (seconds % 1.8) / 1.8;
  const e = p < 0.75 ? PING_CURVE(p / 0.75) : 1;
  el.style.transform = `scale(${1 + e})`;
  el.style.opacity = String(0.5 * (1 - e));
}

/** Tailwind animate-pulse, 2 sn: opaklık 1 → 0,5 → 1. */
export function drawPulse(el: HTMLElement, seconds: number): void {
  const p = (seconds % 2) / 2;
  const e = p < 0.5 ? PULSE_CURVE(p / 0.5) : 1 - PULSE_CURVE((p - 0.5) / 0.5);
  el.style.opacity = String(1 - 0.5 * e);
}

/** Kenar ışığının süresi (sn), genişliği (kartın oranı) ve uçlarda solma payı (döngünün oranı). */
export const LINE_SECONDS = 2.6;
export const LINE_WIDTH = 0.34;
const LINE_FADE = 0.12;
/** Işık tam dışarıdan (−%100) girer, tam dışarı çıkar: kendi enine göre yol. */
const LINE_PATH = 100 + 100 / LINE_WIDTH;

/**
 * Kenar ışığı, 2,6 sn: soldan sağa sabit hızla geçer (durup kalkmaz), uçlarda opaklıkla solar.
 */
export function drawLine(el: HTMLElement, seconds: number): void {
  const p = (seconds % LINE_SECONDS) / LINE_SECONDS;
  el.style.transform = `translateX(${-100 + LINE_PATH * p}%)`;
  el.style.opacity = String(Math.min(1, p / LINE_FADE, (1 - p) / LINE_FADE));
}

/** Yardımcı noktası nabzı (eski .yardimci-nokta), 1,2 sn: 0,35/0,8 → 1/1 → 0,35/0,8; `gecikme` sn sonra başlar. */
export function drawHelper(el: HTMLElement, seconds: number, delay: number): void {
  const t = seconds - delay;
  if (t < 0) return;
  const p = (t % 1.2) / 1.2;
  const e = p < 0.5 ? LINE_CURVE(p / 0.5) : 1 - LINE_CURVE((p - 0.5) / 0.5);
  el.style.opacity = String(0.35 + 0.65 * e);
  el.style.transform = `scale(${0.8 + 0.2 * e})`;
}
