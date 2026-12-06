"use client";

// Kenar çubuğu / alt sekmedeki Toplantı rozeti: kullanıcıyı bekleyen sayısı. İlk değer sunucudan,
// sonra /api/live "toplanti" olayıyla canlı. Onay kartları da bu sayıya dahil (ayrı onay rozeti yok).
import { useEffect, useState } from "react";
import type { MeetingEvent } from "@/lib/live-stream";
import { liveSubscriber } from "@/lib/live-stream";
import { meetingTexts } from "@/lib/strings";
import { cn } from "@/lib/utils";

export function MeetingBadge({
  baslangic: startTime,
  className,
}: {
  baslangic: number;
  className?: string;
}) {
  // Canlı değer gelene dek sunucunun değeri (sayfa yeniden çizilince o da günceldir).
  const [live, setLive] = useState<number | null>(null);
  const number = live ?? startTime;
  useEffect(
    () =>
      liveSubscriber("toplanti", (data) => {
        try {
          const n = (JSON.parse(data) as MeetingEvent).count;
          if (Number.isFinite(n)) setLive(n);
        } catch {
          // bozuk olay
        }
      }),
    [],
  );
  if (number <= 0) return null;
  return (
    <span
      data-toplanti-rozeti={number}
      aria-label={meetingTexts.badge(number)}
      className={cn("bg-brand-strong text-white tabular-nums", className)}
    >
      {number}
    </span>
  );
}
