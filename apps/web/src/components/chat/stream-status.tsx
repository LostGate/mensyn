"use client";

// Akış durum satırı (Claude Desktop kalıbı, ölçüldü): kil turuncusu üç nokta, ardından ikincil
// yazıda "8 sn · Düşünüyor" ya da metin akarken "13 sn · 78 token". Süre her saniye güncellenir.
import { useEffect, useState } from "react";
import { backgroundExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { Appear } from "./collapsible";

/** "8 sn · Düşünüyor" / "13 sn · 78 token"; token varsa etiketin yerini alır. */
export function flowSummary(second: number, label?: string, token?: number): string {
  const duration = backgroundExtraText.seconds(Math.max(0, Math.floor(second)));
  if (token !== undefined && token > 0) return `${duration} · ${backgroundExtraText.token(token)}`;
  return label ? `${duration} · ${label}` : duration;
}

export function FlowStatus({
  baslangic: startTime,
  etiket: label,
  token,
  dot = true,
  className,
}: {
  /** Akışın başladığı an (Date.now() ms); verilmezse bileşenin açıldığı an. */
  baslangic?: number;
  /** Henüz metin yokken gösterilen eylem (ör. "Düşünüyor"). */
  etiket?: string;
  /** Akan yanıtın token sayısı; verilirse etiketin yerine yazılır. */
  token?: number;
  /** Üç nokta; yanında başka bir çalışma göstergesi varsa kapatılır. */
  dot?: boolean;
  className?: string;
}) {
  const [opening] = useState(() => Date.now());
  const [now, setNow] = useState(opening);
  useEffect(() => {
    const time = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(time);
  }, []);
  const second = Math.max(0, Math.floor((now - (startTime ?? opening)) / 1000));
  // Sayaç her saniye değişir ama animasyonsuz; yalnız etiket/token ayrımı değişince belirir.
  const hasNumber = token !== undefined && token > 0;
  const queue = hasNumber ? backgroundExtraText.token(token) : label;

  return (
    <div className={cn("text-muted-foreground flex h-7 items-center gap-3 text-[14px]", className)}>
      {dot && (
        <span className="flex items-center gap-[3px]" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="akis-noktasi bg-brand size-[3px] rounded-full"
              style={{ animationDelay: `${i * 160}ms` }}
            />
          ))}
        </span>
      )}
      <span className="tabular-nums" aria-live="off">
        {backgroundExtraText.seconds(second)}
        {queue && <Appear anahtar={hasNumber ? "token" : (label ?? "")}>{` · ${queue}`}</Appear>}
      </span>
      {label && (
        <span className="sr-only" aria-live="polite">
          {label}
        </span>
      )}
    </div>
  );
}
