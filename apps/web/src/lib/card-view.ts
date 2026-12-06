"use client";

// Ekip ekranındaki çalışan kartlarının görünümü (Ayarlar > Tema > Çalışan kartları). Cihaza özel
// tercih: tema gibi localStorage'da durur. Seçim aynı penceredeki kartlara olayla, öteki pencerelere
// `storage` olayıyla anında ulaşır.
import { useSyncExternalStore } from "react";

/**
 * - ayrintili: bugünkü kart (maskot, durum, son adım, bağlam, süre); varsayılan.
 * - karma: canlı terminal, üstünde tek satır özet, altta bağlam ve süre.
 * - terminal: yalnız ad/durum başlığı ve canlı Claude Code terminali.
 */
export const CARD_VIEWS = ["ayrintili", "karma", "terminal"] as const;
export type CardView = (typeof CARD_VIEWS)[number];

export const CARD_VIEW_KEY = "ws-kart-gorunum";
export const DEFAULT_CARD_VIEW: CardView = "ayrintili";
const CHANGE_EVENT = "ws:kart-gorunum";

export function isCardView(v: unknown): v is CardView {
  return typeof v === "string" && (CARD_VIEWS as readonly string[]).includes(v);
}

/** Kartta canlı terminal görünür mü (karma ve yalnız terminal). */
export const showsTerminal = (v: CardView) => v !== "ayrintili";

export function readCardView(): CardView {
  try {
    const v = localStorage.getItem(CARD_VIEW_KEY);
    return isCardView(v) ? v : DEFAULT_CARD_VIEW;
  } catch {
    return DEFAULT_CARD_VIEW;
  }
}

export function subscribeCardView(changed: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === CARD_VIEW_KEY) changed();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, changed);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, changed);
  };
}

export function useCardView(): CardView {
  return useSyncExternalStore(subscribeCardView, readCardView, () => DEFAULT_CARD_VIEW);
}

export function selectCardView(v: CardView) {
  try {
    localStorage.setItem(CARD_VIEW_KEY, v);
  } catch {
    // depolama kapalı (gizli pencere): seçim kaydedilemez
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
