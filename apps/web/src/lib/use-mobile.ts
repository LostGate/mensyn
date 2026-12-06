"use client";

// globals.css'teki `mobil` varyantının JS karşılığı (telefon: dar ekran ya da yatay tutulan
// dokunmatik alçak ekran). Sunucuda ve ilk boyamada null (bilinmiyor).
import { useSyncExternalStore } from "react";

export const MOBILE_QUERY = "(max-width: 767.98px), (pointer: coarse) and (max-height: 540px)";
export const TOUCH_QUERY = "(pointer: coarse)";

function queryHook(query: string) {
  const subscriber = (notify: () => void) => {
    const m = window.matchMedia(query);
    m.addEventListener("change", notify);
    return () => m.removeEventListener("change", notify);
  };
  return () =>
    useSyncExternalStore(
      subscriber,
      () => window.matchMedia(query).matches,
      () => null,
    );
}

/** Telefon düzeni mi (null: henüz bilinmiyor). */
export const useMobile: () => boolean | null = queryHook(MOBILE_QUERY);

/** Anlık denetim (olay işleyicilerinde). */
export const isTouch = () =>
  typeof window !== "undefined" && window.matchMedia(TOUCH_QUERY).matches;
