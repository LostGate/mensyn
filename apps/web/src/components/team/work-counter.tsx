"use client";
// Kartın sağ altında çalışma süresi: Claude Code'un tur sayacıyla aynı başlangıç (sunucudaki
// transcript'ten `turBas`). Saniyede bir yalnız bu küçük bileşen yenilenir; kartın geri kalanı
// yeniden çizilmez. Üye boşa düşünce son süre solarak kaybolur.
import { useEffect, useState } from "react";
import { activeLanguage } from "@/lib/language";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

/** Geçen süre → kısa metin: "12 sn", "3 dk 05 sn", "1 sa 04 dk" (en: "12s", "3m 05s", "1h 04m"). */
export function durationText(ms: number, lang: "tr" | "en" = activeLanguage()): string {
  const [s, m, h] = lang === "tr" ? [" sn", " dk", " sa"] : ["s", "m", "h"];
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}${s}`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}${m} ${String(seconds % 60).padStart(2, "0")}${s}`;
  return `${Math.floor(minutes / 60)}${h} ${String(minutes % 60).padStart(2, "0")}${m}`;
}

export function WorkCounter({ bas: start }: { bas: string | undefined }) {
  // Gizlenirken son süre solarak çıksın: başlangıç kalkınca son değer tutulur.
  const [last, setLast] = useState(start);
  if (start && start !== last) setLast(start);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!start) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [start]);
  const startTime = last ? Date.parse(last) : NaN;
  const text = Number.isNaN(startTime) ? "" : durationText(now - startTime);
  return (
    <span
      data-calisma-sayaci={start ? "akiyor" : "gizli"}
      aria-hidden={!start || undefined}
      title={start ? teamExtraText.typeDuration : undefined}
      className={cn(
        "text-[11px] leading-none tracking-[-0.005em] whitespace-nowrap text-terminal-muted tabular-nums transition-opacity duration-(--sure-orta) ease-out",
        start ? "opacity-100" : "opacity-0",
      )}
    >
      {text}
    </span>
  );
}
