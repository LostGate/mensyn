"use client";

// Canlı güncelleme (M6): /api/stream SSE'sine abone olur; değişiklik gelince sunucu bileşenlerini tazeler.
// Bağlantı koparsa EventSource kendiliğinden yeniden bağlanır.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function LiveUpdates() {
  const router = useRouter();
  useEffect(() => {
    let first = true;
    let timer: number | undefined;
    const source = new EventSource("/api/stream");
    source.addEventListener("degisim", () => {
      // İlk olay bağlantı anındaki durumdur; sayfa zaten güncel.
      if (first) {
        first = false;
        return;
      }
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        router.refresh();
      }, 200);
    });
    return () => {
      source.close();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [router]);
  return null;
}
