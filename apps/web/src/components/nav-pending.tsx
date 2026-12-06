"use client";

// Kenar çubuğu bağlantısının anlık geri bildirimi: tıklandığı anda seçim zemini oraya kayar
// (NavGostergesi), sayfa gelene kadar küçük bir nokta nabız atar. Link'in içinde (useLinkStatus).
import { useLinkStatus } from "next/link";

export function NavPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      data-bekliyor
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 rounded-lg"
    >
      <span className="bg-muted-foreground absolute top-1/2 right-2 size-1.5 -translate-y-1/2 animate-pulse rounded-full collapsed:hidden" />
    </span>
  );
}

/** Telefon sekme çubuğu: dokunulan sekme sayfa gelmeden seçili görünsün diye işaret (globals.css). */
export function TabWaiting() {
  const { pending } = useLinkStatus();
  return pending ? <span data-bekliyor hidden /> : null;
}
