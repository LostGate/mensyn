// Komuta merkezinin küçük parçaları: durağan yüz (ajan kartlarının küçük hâli), ilerleme halkası,
// proje harfi ve kısa süre ("25 dk", "4 g").
import type { CSSProperties } from "react";
import type { MemberStatus } from "@/lib/command-center-types";
import { local } from "@/lib/language";
import { commandCenterExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

/** Proje vurgu rengi adı → CSS değişkeni. */
export const emphasis = (color: string): string => `var(--accent-${color || "blue"})`;

export function Face({
  durum: status,
  height = 24,
  etiket: label,
  className,
}: {
  durum: MemberStatus;
  height?: 20 | 24 | 32;
  etiket?: string;
  className?: string;
}) {
  return (
    <span
      className={cn("km-yuz", height === 32 && "b32", height === 20 && "b20", className)}
      data-durum={status}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
    />
  );
}

export function Letter({
  ad: name,
  renk: color,
  className,
}: {
  ad: string;
  renk: string;
  className?: string;
}) {
  return (
    <span
      className={className ?? "km-harf"}
      style={{ "--pc": emphasis(color) } as CSSProperties}
      aria-hidden
    >
      {name.trim().charAt(0).toLocaleUpperCase(local())}
    </span>
  );
}

/** İlerleme halkası: dış çember ve oran kadar dolu dilim; haritası yoksa kesik çizgi. */
export function Ring({ oran: ratio, renk: color }: { oran: number | null; renk: string }) {
  if (ratio === null) {
    return (
      <svg className="km-halka" viewBox="0 0 16 16" aria-hidden>
        <circle
          cx="8"
          cy="8"
          r="6.5"
          fill="none"
          stroke="var(--subtle-foreground)"
          strokeWidth="1.25"
          strokeDasharray="2 2.1"
        />
      </svg>
    );
  }
  const r = 4;
  const o = Math.min(1, Math.max(0, ratio));
  const angle = o * 2 * Math.PI;
  const x = 8 + r * Math.sin(angle);
  const y = 8 - r * Math.cos(angle);
  const slice =
    o >= 0.999
      ? null
      : `M8 8 L8 ${8 - r} A${r} ${r} 0 ${o > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;
  return (
    <svg className="km-halka" viewBox="0 0 16 16" aria-hidden style={{ color: emphasis(color) }}>
      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      {o >= 0.999 ? (
        <circle cx="8" cy="8" r={r} fill="currentColor" />
      ) : o > 0 && slice ? (
        <path d={slice} fill="currentColor" />
      ) : null}
    </svg>
  );
}

/** Kısa göreli süre: "şimdi", "25 dk", "3 sa", "4 g". */
export function shortDuration(iso: string | number | null | undefined, now: number): string {
  if (iso === null || iso === undefined) return "";
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  const minutes = Math.max(0, Math.round((now - t) / 60_000));
  if (minutes < 1) return commandCenterExtraText.simdi;
  if (minutes < 60) return commandCenterExtraText.dk(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return commandCenterExtraText.hours(hours);
  return commandCenterExtraText.gun(Math.floor(hours / 24));
}

/** Süre (ms) → "42 dk", "1 sa 10 dk". */
export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return commandCenterExtraText.dk(minutes);
  const hours = Math.floor(minutes / 60);
  return minutes % 60
    ? commandCenterExtraText.hoursMinutes(hours, minutes % 60)
    : commandCenterExtraText.hours(hours);
}
