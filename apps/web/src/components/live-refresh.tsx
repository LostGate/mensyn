"use client";

// Verilen /api/live olayı gelince sunucu bileşenlerini tazeler (ör. Kullanım sayfası yeni anlık
// görüntüyle). Bağlantı anındaki ilk olay atlanır; sayfa zaten güncel.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { liveSubscriber, type LiveEvent } from "@/lib/live-stream";

export function RefreshLive({ olay: event }: { olay: LiveEvent }) {
  const router = useRouter();
  useEffect(() => {
    let first: string | null = null;
    return liveSubscriber(event, (data) => {
      if (first === null) {
        first = data;
        return;
      }
      if (data !== first) {
        first = data;
        router.refresh();
      }
    });
  }, [event, router]);
  return null;
}
