"use client";
// Kullanıcıyı bekleyenler, canlı: ilk değer sunucudan, sonra /api/live "toplanti" olayı (tek bağlantı,
// lib/canli-akis.ts). Ekip kartı, üst çubuk düğmesi ve pencere başlığı aynı kaynaktan beslenir.
import { useEffect, useState } from "react";
import { liveSubscriber, type MeetingEvent } from "@/lib/live-stream";

export function useMeetingEvent(first: MeetingEvent): MeetingEvent {
  const [event, setEvent] = useState(first);
  useEffect(
    () =>
      liveSubscriber("toplanti", (data) => {
        try {
          setEvent(JSON.parse(data) as MeetingEvent);
        } catch {
          // bozuk olay: sıradakini bekle
        }
      }),
    [],
  );
  return event;
}

/** Üst çubuktaki düğme bir çalışan kartına odaklansın diye (TeamGrid dinler). */
export const TEAM_FOCUS_EVENT = "ws-ekip-odak";
