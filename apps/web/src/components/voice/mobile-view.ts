"use client";

// Telefon düzeni mi? globals.css `mobil` değişkeniyle aynı koşul: dar ekran ya da yatay tutulan telefon.
// Sesli mod telefonda tam ekran perde, masaüstünde sohbet sütununda kart gösterir.
import { useSyncExternalStore } from "react";

export const MOBILE_QUERY = "(max-width: 767.98px), (pointer: coarse) and (max-height: 540px)";

function subscriber(fn: () => void) {
  const m = window.matchMedia(MOBILE_QUERY);
  m.addEventListener("change", fn);
  return () => m.removeEventListener("change", fn);
}

export function useMobileView(): boolean {
  return useSyncExternalStore(
    subscriber,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}
