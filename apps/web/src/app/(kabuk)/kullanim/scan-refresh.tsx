"use client";

// Oturum kayıtları taranırken (ilk açılış, birkaç GB) sayfa kısa aralıkla tazelenir; tarama bitince
// sunucu `taraniyor` göndermez ve bileşen durur.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function RefreshScan({ taraniyor: scanning }: { taraniyor: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!scanning) return;
    const id = setInterval(() => router.refresh(), 2_000);
    return () => clearInterval(id);
  }, [scanning, router]);
  return null;
}
