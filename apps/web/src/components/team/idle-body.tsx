"use client";
// Boştaki ve kapalı ekip kartının gövdesi (2026-12-03): durağan, sönük. Canlı yüz yerine uyuyan
// karakterin gri silueti; altında son iş ve ne zamandır boşta olduğu. Bu dosya kare saatine ve yüz
// motoruna hiçbir yoldan bağlanmaz (ekip-karti.test.ts içe aktarma ağacını denetler): boştaki kart
// pencereye sürekli kare çizdirmez. Süre yarım dakikada bir tazelenir.
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { type IdleInfo } from "@/lib/team-card";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

/**
 * Uyuyan karakter: ekip maskotunun silueti (gövde, kollar, bacaklar) düz gri; gözler kapalı yay,
 * sağ üstte küçük "z". Kapalı terminalde gözler düz çizgi, "z" yok ve daha sönük.
 */
export function SleepingSilhouette({
  kapali: closed = false,
  className,
}: {
  kapali?: boolean;
  className?: string;
}) {
  const body = closed ? "rgb(255 255 255 / 0.045)" : "rgb(255 255 255 / 0.07)";
  const edge = closed ? "rgb(255 255 255 / 0.06)" : "rgb(255 255 255 / 0.09)";
  const eye = closed ? "rgb(255 255 255 / 0.16)" : "rgb(255 255 255 / 0.3)";
  return (
    <svg
      viewBox="0 0 96 80"
      data-uyuyan-siluet={closed ? "kapali" : "bosta"}
      className={cn("block", className)}
      aria-hidden
    >
      <ellipse cx="48" cy="72" rx="27" ry="2.5" fill="rgb(0 0 0 / 0.35)" />
      <g fill={body} stroke={edge} strokeWidth="1">
        <rect x="27.5" y="56.5" width="11" height="12" rx="3.5" />
        <rect x="57.5" y="56.5" width="11" height="12" rx="3.5" />
        <rect x="9.5" y="31.5" width="12" height="13" rx="4.5" />
        <rect x="74.5" y="31.5" width="12" height="13" rx="4.5" />
        <rect x="18.5" y="14.5" width="59" height="45" rx="11" />
      </g>
      <g fill="none" stroke={eye} strokeWidth="2.25" strokeLinecap="round">
        {closed ? (
          <>
            <path d="M34.5 38h9" />
            <path d="M52.5 38h9" />
          </>
        ) : (
          <>
            <path d="M34 36.5q4.75 4 9.5 0" />
            <path d="M52.5 36.5q4.75 4 9.5 0" />
          </>
        )}
      </g>
      {!closed && (
        <g fill="rgb(255 255 255 / 0.22)" fontFamily="inherit" fontWeight="500">
          <text x="80" y="15" fontSize="9">
            z
          </text>
          <text x="86.5" y="8" fontSize="6.5">
            z
          </text>
        </g>
      )}
    </svg>
  );
}

/** "42 dk boşta" (dile göre); lib/ekip-karti `bostaSuresi` ile aynı eşikler. */
function idleText(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return teamExtraText.idleJustNow;
  if (minutes < 60) return teamExtraText.idleMinutes(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return teamExtraText.idleHours(hours);
  return teamExtraText.idleDay(Math.floor(hours / 24));
}

/** "42 dk boşta": yarım dakikada bir tazelenir (kare saatine bağlı değil). */
function IdleDuration({ beri: since }: { beri: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return <span data-bosta-suresi>{idleText(now - since)}</span>;
}

export function IdleBody({
  bilgi: info,
  kapali: closed,
  etiket: label,
}: {
  bilgi: IdleInfo;
  kapali: boolean;
  /** Kapalı kartta durumun kısa açıklaması ("Terminal kapalı", "Bağlantı yok"…). */
  etiket?: string;
}) {
  return (
    <div
      data-kart-govde={closed ? "kapali" : "bosta"}
      className="kart-orta pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 px-6 pb-9"
    >
      <SleepingSilhouette
        kapali={closed}
        className="kart-siluet -mt-3 h-auto w-[clamp(60px,21cqw,112px)] shrink-0"
      />
      <div className="flex max-w-full min-w-0 flex-col items-center gap-1 text-center">
        {closed ? (
          <span className="text-[13px] leading-[19px] text-terminal-muted">
            {label ?? teamExtraText.terminalClosed}
          </span>
        ) : info.sonIs ? (
          <span
            data-son-is
            title={info.sonIs}
            className="line-clamp-2 max-w-[min(100%,340px)] text-[13px] leading-[19px] tracking-[-0.005em] text-terminal-muted [overflow-wrap:anywhere]"
          >
            <span>{info.acik ? teamExtraText.openTaskPrefix : teamExtraText.sonIs}</span>
            {info.sonIs}
          </span>
        ) : (
          <span className="text-[13px] leading-[19px] text-terminal-muted">
            {teamExtraText.taskWaiting}
          </span>
        )}
        {!closed && info.acik && (
          // Açık görev teslim edilmedi: işaret yok (bitmiş gibi okunmasın), yalnız numara ve adımlar.
          <span data-acik-gorev className="text-[12px] leading-4 text-terminal-muted tabular-nums">
            {info.acik.line}
          </span>
        )}
        {!closed && info.teslim && (
          // Teslim etti, incelemede: boşta kart gibi sakin; uyarı tonu yok, yalnız küçük bir onay işareti.
          <span
            data-teslim
            className="flex items-center gap-1 text-[12px] leading-4 text-terminal-muted"
          >
            <Check className="size-3 shrink-0 opacity-70" strokeWidth={2.25} aria-hidden />
            {info.teslim}
          </span>
        )}
        {!closed && (info.proje || info.beri !== null) && (
          <span className="text-[12px] leading-4 text-terminal-muted tabular-nums">
            {info.proje}
            {info.proje && info.beri !== null ? " · " : ""}
            {info.beri !== null && <IdleDuration beri={info.beri} />}
          </span>
        )}
      </div>
    </div>
  );
}
