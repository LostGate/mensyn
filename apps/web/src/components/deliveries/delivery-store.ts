"use client";

// Teslim listesinin sayfa içindeki tek kaynağı: liste görünümü 5 sn'de bir yoklar ve buraya yazar,
// başlıktaki takvim buradan okur (ikinci bir yoklama açılmaz).
import { useSyncExternalStore } from "react";
import type { Delivery } from "@/lib/deliveries";

let list: Delivery[] | null = null;
const listeners = new Set<() => void>();

export function writeDeliveryList(files: Delivery[] | null): void {
  list = files;
  for (const d of listeners) d();
}

function subscriber(d: () => void) {
  listeners.add(d);
  return () => void listeners.delete(d);
}

export function useDeliveryList(first: Delivery[]): Delivery[] {
  return useSyncExternalStore(
    subscriber,
    () => list ?? first,
    () => first,
  );
}
