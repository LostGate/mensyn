"use client";

// Sohbet üst çubuğunda bekleyenler düğmesi (2026-11-16): bekleyen varsa kimin beklediğini adıyla
// yazar ("çalışan izin istiyor"); tıklanınca o çalışanın kartına odaklanır (kart ızgarası açıksa), yoksa
// Toplantı'ya gider. Bekleyen yokken sunucunun özetini gösterir. Canlı (/api/live "toplanti").
import Link from "next/link";
import { TEAM_FOCUS_EVENT, useMeetingEvent } from "@/components/pending-stream";
import type { MeetingEvent } from "@/lib/live-stream";
import { pendingButtonText, cardsInOrder } from "@/lib/team-pending";
import { cn } from "@/lib/utils";

export function PendingButton({
  first,
  summary: summary,
  className,
}: {
  first: MeetingEvent;
  /** Bekleyen yokken: "2 süren iş" ya da "Bekleyen bir şey yok". */
  summary: string;
  className?: string;
}) {
  const event = useMeetingEvent(first);
  const named = pendingButtonText(event.team ?? [], event.items);
  const waiting = named !== null;
  // İlk bekleyen kart (kart sırasıyla); onay kartı varsa ve çalışan beklemiyorsa Toplantı.
  const target = cardsInOrder(event.team ?? [])[0]?.role;
  return (
    <Link
      href="/toplanti"
      data-bekleyen-dugmesi={event.count}
      onClick={(e) => {
        // Kart ızgarası ekrandaysa sayfadan çıkmadan karta git.
        if (!target || !document.querySelector(`[data-terminal-pane="${target}"]`)) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(TEAM_FOCUS_EVENT, { detail: target }));
      }}
      className={cn(
        "basilir hover:bg-muted hover:border-border-strong inline-flex h-8 max-w-[280px] min-w-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium mobil:h-11",
        waiting
          ? "text-foreground mobil:my-1.5 mobil:w-full mobil:max-w-none mobil:justify-center"
          : "text-foreground-soft mobil:hidden",
        className,
      )}
    >
      {waiting && (
        <span className="bg-status-waiting size-1.5 shrink-0 rounded-full" aria-hidden />
      )}
      <span className="truncate">{named ?? summary}</span>
    </Link>
  );
}
