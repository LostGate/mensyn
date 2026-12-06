"use client";

// Ana ekran üst şeridindeki "Oturum %x · Hafta %y": ilk değer sunucudan, sonra /api/live "kullanim"
// olayıyla (koordinatör yeni anlık görüntü yazınca) tıklamadan güncellenir.
import Link from "next/link";
import { useEffect, useState } from "react";
import { liveSubscriber, type UsageEvent } from "@/lib/live-stream";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

export function UsageLine(startTime: UsageEvent) {
  const [v, setV] = useState<UsageEvent>(startTime);
  useEffect(
    () =>
      liveSubscriber("kullanim", (data) => {
        try {
          setV(JSON.parse(data) as UsageEvent);
        } catch {
          // bozuk olay yok sayılır
        }
      }),
    [],
  );
  const line = texts.kullanim.kisa(v.session, v.week);
  if (!line) return null;
  const high = Math.max(v.session ?? 0, v.week ?? 0) >= 80;
  return (
    <Link
      href="/kullanim"
      data-kullanim-satiri={`${v.session ?? ""}/${v.week ?? ""}`}
      className={cn(
        "transition-soft ml-auto text-[13px] tabular-nums transition-colors mobil:hidden",
        high ? "text-status-waiting font-medium" : "text-subtle-foreground hover:text-foreground",
      )}
    >
      {line}
    </Link>
  );
}
