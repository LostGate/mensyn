"use client";

// Katlanır gövde (grid-template-rows akordeonu). İçerik açıkken ve kapanış geçişi bitene dek DOM'da
// kalır (kapanış animasyonu görünür), sonra sökülür: kapalı yüzlerce satır DOM'da yer tutmaz.
// Geçiş CSS'te olduğu için yarıda tersine çevrilebilir. İlk çizimde açıksa animasyon oynamaz.
import { useEffect, useState, type ReactNode, type TransitionEvent } from "react";
import { cn } from "@/lib/utils";

/** Kapanış olayı gelmezse içeriği yine de sökmek için emniyet süresi (> 220 ms geçiş). */
const SAFETY_MS = 300;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Dropdown({
  acik: open,
  children,
  className,
}: {
  acik: boolean;
  children: ReactNode;
  className?: string;
}) {
  // bagli: içerik DOM'da mı. Sarmal hep DOM'da ve kapalıyken 0fr olduğu için içerik açılışla aynı
  // karede bağlanır; geçiş kendiliğinden oynar (bekleme karesi yok).
  const [connected, setConnected] = useState(open);
  if (open && !connected) setConnected(true);

  useEffect(() => {
    if (open) return;
    // Geçiş olayı gelmezse (ya da az hareket tercihinde) içerik yine sökülür.
    const z = window.setTimeout(() => setConnected(false), reducedMotion() ? 0 : SAFETY_MS);
    return () => window.clearTimeout(z);
  }, [open]);

  const done = (e: TransitionEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && e.propertyName === "grid-template-rows" && !open) {
      setConnected(false);
    }
  };

  return (
    <div className={cn("s-acilir", className)} data-acik={open} onTransitionEnd={done}>
      <div inert={!open}>{connected && children}</div>
    </div>
  );
}

/**
 * Metin değişince yalnız opacity ile kısa belirir (translate yok, düzen oynamaz). İlk çizimde
 * oynamaz; `anahtar` değiştikçe yeniden oynar.
 */
export function Appear({
  anahtar: key,
  className,
  children,
}: {
  anahtar: string;
  className?: string;
  children: ReactNode;
}) {
  const [previous, setPrevious] = useState(key);
  const [number, setNumber] = useState(0);
  if (previous !== key) {
    setPrevious(key);
    setNumber((s) => s + 1);
  }
  return (
    <span key={number} className={cn(className, number > 0 && "s-belir")}>
      {children}
    </span>
  );
}
