"use client";

// Proje sohbetinde okunmamış varken adın yanında küçük nokta (Linear/Slack kalıbı). Renk durumu söyler:
// sarı cevap bekleyen soru (halkalı, en belirgin), kırmızı yeni mesaj/bildirim, yeşil sonuç geldi.
// Belirirken bir kez büyür; sürekli animasyon yok.
import type { UnreadType } from "@workspace/db";
import { texts } from "@/lib/strings";
import { useUnread } from "@/lib/unread";
import { cn } from "@/lib/utils";

const COLOR: Record<UnreadType, string> = {
  soru: "bg-status-waiting ring-status-waiting/25 ring-[3px]",
  yeni: "bg-status-error",
  sonuc: "bg-status-done",
};

export function UnreadDot({ tur: type, className }: { tur: UnreadType; className?: string }) {
  const label = texts.upper.unread[type];
  return (
    <span
      // Tür değişince (ör. yeni → soru) yeniden belirir.
      key={type}
      role="status"
      data-okunmamis={type}
      title={label}
      aria-label={label}
      className={cn(
        "animate-nokta size-2 shrink-0 rounded-full motion-reduce:animate-none",
        COLOR[type],
        className,
      )}
    />
  );
}

/** Anahtarı (slug, genel "") verilen sohbetin noktası; okunmamış yoksa hiçbir şey (sunucu bileşenlerinden). */
export function ChatUnreadDot({
  anahtar: key,
  className,
}: {
  anahtar: string;
  className?: string;
}) {
  const type = useUnread()[key];
  return type ? <UnreadDot tur={type} className={className} /> : null;
}
