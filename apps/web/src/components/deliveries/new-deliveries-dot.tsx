"use client";

// Kenar çubuğunda "Teslimler" yanında küçük nokta: son ziyaretten sonra yeni dosya düştüyse görünür.
import { useEffect, useState } from "react";
import { deliveryText } from "@/lib/strings";
import { readSeen, SEEN_EVENT, type DeliveryListResponse } from "./seen";

const POLL_MS = 30_000;

export function NewDeliveriesDot() {
  const [latest, setLatest] = useState<string | null>(null);
  const [seen, setSeen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/deliveries", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as DeliveryListResponse;
        if (alive) setLatest(data.files[0]?.modifiedAt ?? null);
      } catch {
        // Ağ hatası: bir sonraki yoklamada denenir.
      }
    };
    const sync = () => setSeen(readSeen());
    sync();
    void load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(SEEN_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(SEEN_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  // İlk ziyaretten önce işaret yok (her şey "yeni" sayılmasın).
  if (!latest || !seen || latest <= seen) return null;
  return (
    <span
      className="bg-brand-strong collapsed:absolute collapsed:top-1 collapsed:right-1 size-2 shrink-0 rounded-full"
      title={deliveryText.newDelivery}
      aria-label={deliveryText.newDelivery}
    />
  );
}
