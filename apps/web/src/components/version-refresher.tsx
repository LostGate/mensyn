"use client";

// Canlı güncelleme: web sunucusu yeni sürümle açıldıysa (scripts/live-update.ps1) sayfa kendini
// yeniler; eski sayfanın parçaları yeni sunucuda bulunmaz. Sesli mod açıkken ya da yazılmakta olan
// bir metin varken beklenir. Terminaller ve sohbet geçmişi sunucudan geri yüklenir.
import { useEffect, useRef } from "react";
import { useVoiceMode } from "@/components/voice/voice-mode-provider";

const CHECK_MS = 15_000;

/** Odaktaki alanda yazılmış (gönderilmemiş) metin var mı? */
function beingWritten(): boolean {
  const el = document.activeElement;
  return (
    (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.value.trim() !== ""
  );
}

export function VersionRefresher() {
  const voice = useVoiceMode();
  const voiceStatus = useRef(voice.durum);
  useEffect(() => {
    voiceStatus.current = voice.durum;
  }, [voice.durum]);

  useEffect(() => {
    let first: string | null = null;
    let newVersion = false;
    const check = async () => {
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        if (res.ok) {
          const { commit } = (await res.json()) as { commit?: string | null };
          if (commit && first === null) first = commit;
          else if (commit && commit !== first) newVersion = true;
        }
      } catch {
        // sunucu yeniden başlıyor olabilir
      }
      if (newVersion && voiceStatus.current === "kapali" && !beingWritten()) location.reload();
    };
    void check();
    const t = setInterval(() => void check(), CHECK_MS);
    return () => clearInterval(t);
  }, []);
  return null;
}
