"use client";

// Proje sohbetlerinin okunmamış durumu (kenar çubuğu noktası, telefon çipleri).
// Sunucu gerçeği /api/live "okunmamis" olayıyla gelir; açık ve görünür sohbet hiç nokta göstermez,
// okunan sohbetin noktası sunucu yanıtı beklenmeden hemen kalkar.
import { useSyncExternalStore } from "react";
import type { UnreadType } from "@workspace/db";
import { liveSubscriber, type UnreadEvent } from "./live-stream";

/** Genel oturumun anahtarı (kenar çubuğunda "Tüm projeler"); projeler slug'larıyla. */
export const GENERAL = "";

let server: UnreadEvent = {};
/** Okundu isteği gönderilen ama sunucudan yeni durumu henüz gelmemiş oturumlar. */
const print = new Map<string, "bekliyor" | "yanitlandi">();
/** Şu an açık ve görünür sohbet (yoksa null). */
let open: string | null = null;
let view: UnreadEvent = {};
const listeners = new Set<() => void>();
let release: (() => void) | null = null;

function compute() {
  const newValue: UnreadEvent = {};
  for (const [a, t] of Object.entries(server)) {
    if (a === open || print.has(a)) continue;
    newValue[a] = t;
  }
  const before = JSON.stringify(view);
  if (JSON.stringify(newValue) === before) return;
  view = newValue;
  for (const d of listeners) d();
}

function subscriber(d: () => void): () => void {
  listeners.add(d);
  release ??= liveSubscriber("okunmamis", (data) => {
    try {
      server = JSON.parse(data) as UnreadEvent;
    } catch {
      return;
    }
    // Okundu yanıtından sonra gelen ilk sunucu durumu yerel bastırmayı devralır.
    for (const [a, d] of print) if (d === "yanitlandi") print.delete(a);
    compute();
  });
  return () => {
    listeners.delete(d);
    if (listeners.size === 0 && release) {
      release();
      release = null;
    }
  };
}

/** Okunmamış oturumlar → gösterge türü (açık sohbet hariç). */
export function useUnread(): UnreadEvent {
  return useSyncExternalStore(
    subscriber,
    () => view,
    () => EMPTY,
  );
}
const EMPTY: UnreadEvent = {};

/** Görünür sohbeti bildirir (null: sohbet açık değil ya da pencere gizli). */
export function setOpenChat(key: string | null) {
  if (open === key) return;
  open = key;
  compute();
}

/** Sohbet okundu: nokta hemen kalkar, sunucuya yazılır (`ogeId`: görünen son öğe). */
export function markRead(key: string, itemId?: string) {
  print.set(key, "bekliyor");
  compute();
  void fetch("/api/chat/read", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      project: key === GENERAL ? null : key,
      ...(itemId ? { itemId } : {}),
    }),
    keepalive: true,
  })
    .catch(() => {
      // Yazılamadıysa sunucu durumu geri gelir (nokta yeniden görünür).
    })
    .finally(() => {
      if (print.get(key) === "bekliyor") print.set(key, "yanitlandi");
      // Sunucu durumu değişmezse (zaten okunmuştu) olay gelmez: kısa süre sonra bastırma düşer.
      setTimeout(() => {
        if (print.get(key) === "yanitlandi") {
          print.delete(key);
          compute();
        }
      }, 2500);
    });
}

export type { UnreadType as OkunmamisTuru };
