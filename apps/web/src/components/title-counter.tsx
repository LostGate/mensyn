"use client";

// Pencere başlığında bekleyen sayısı (2026-11-16): "(2) Workspace". Workspace arkadayken de görev
// çubuğunda ve sekmede görünür. Sayfa değişince Next başlığı yeniden yazar; sayı tekrar eklenir.
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { liveSubscriber, type MeetingEvent } from "@/lib/live-stream";
import { windowTitle } from "@/lib/team-pending";
import { texts } from "@/lib/strings";

export function TitleCounter({ baslangic: startTime }: { baslangic: number }) {
  const [number, setNumber] = useState(startTime);
  const path = usePathname();
  useEffect(
    () =>
      liveSubscriber("toplanti", (data) => {
        try {
          const n = (JSON.parse(data) as MeetingEvent).count;
          if (Number.isFinite(n)) setNumber(n);
        } catch {
          // bozuk olay
        }
      }),
    [],
  );
  useEffect(() => {
    const write = () => {
      const requested = windowTitle(texts.appName, number);
      if (document.title !== requested) document.title = requested;
    };
    write();
    // Next sayfa geçişinde <title>'ı kendisi yazar: değişince yeniden uygula.
    const title = document.querySelector("title");
    const watcher = title ? new MutationObserver(write) : null;
    if (title) watcher?.observe(title, { childList: true, characterData: true, subtree: true });
    return () => watcher?.disconnect();
  }, [number, path]);
  return null;
}
