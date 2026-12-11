// Oturum bağlamı göstergesi: küçük yatay doluluk çubuğu; istenirse yanında token sayısı ("142K"). Ölçek
// modelin penceresi değil, mutlak token: oturumlar ~200k'da yenilendiği için çubuk 300k'da tam dolar.
// Dolgu yeşil → turuncu → kırmızı gradyandır: gradyan izin tamamına yayılır, dolgu ilerledikçe görünen
// kısım uzar; ucu o anki seviyenin rengi.
import { percent as yuzdeYaz } from "@/lib/language";
import { paddingCropping } from "@/lib/motion";
import { shellExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";

/** Renk eşikleri (token): bu değerlere kadar yeşil, tam turuncu, turuncu, tam kırmızı (= çubuk dolu). */
export const CONTEXT_THRESHOLDS = {
  yesil: 150_000,
  orange: 200_000,
  orangeEnd: 250_000,
  tam: 300_000,
} as const;

/** Doluluk oranı (0–1): 300k ve üstü tam dolu. */
export function contextRatio(token: number): number {
  return Math.min(1, Math.max(0, token / CONTEXT_THRESHOLDS.tam));
}

const pause = (token: number) => `${+((token / CONTEXT_THRESHOLDS.tam) * 100).toFixed(2)}%`;

/** İzin tamamına yayılan renk geçişi (durum token'larından; iki temada da). */
export const CONTEXT_GRADIENT = `linear-gradient(to right, var(--status-done) ${pause(CONTEXT_THRESHOLDS.yesil)}, var(--status-waiting) ${pause(CONTEXT_THRESHOLDS.orange)}, var(--status-waiting) ${pause(CONTEXT_THRESHOLDS.orangeEnd)}, var(--status-error) 100%)`;

/** Dolgu genişliği (%): sıfırdan büyükse en az birkaç piksellik nokta görünsün. */
export function paddingWidth(ratio: number): number {
  return ratio > 0 ? Math.max(ratio * 100, 4) : 0;
}

/** Kısa token sayısı: 142_300 → "142K", 1_000_000 → "1M", 800 → "800". */
export function shortToken(n: number): string {
  if (n >= 999_500) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(Math.max(0, Math.round(n)));
}

export function ContextBar({
  token,
  className,
  traceColor = "bg-current/15",
  sayi: number = false,
  baslik: title,
}: {
  token: number;
  className?: string;
  /** Boş kısmın rengi (yüzeye göre). */
  traceColor?: string;
  /** Çubuğun yanında token sayısını yaz (hover beklemeden). */
  sayi?: boolean;
  /** Fareyle üstüne gelince görünen ipucu; null: ipucu yok (kapsayan öğe kendi ipucunu verir). */
  baslik?: string | null;
}) {
  const ratio = contextRatio(token);
  const percent = Math.round(ratio * 1000) / 10;
  const width = paddingWidth(ratio);
  const bar = (
    <span
      role="meter"
      aria-label={shellExtraText.sessionContextFull(yuzdeYaz(percent))}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      title={
        title === null ? undefined : (title ?? shellExtraText.sessionContext(shortToken(token)))
      }
      data-baglam-cubugu
      data-baglam-oran={ratio.toFixed(3)}
      className={cn(
        "relative inline-block h-1 w-11 shrink-0 overflow-hidden rounded-full",
        traceColor,
        !number && className,
      )}
    >
      <span
        className="absolute inset-0 bg-no-repeat transition-[clip-path] duration-(--sure-yuzey) ease-out"
        style={{
          clipPath: paddingCropping(width),
          backgroundImage: CONTEXT_GRADIENT,
        }}
      />
    </span>
  );
  if (!number) return bar;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5", className)}>
      {bar}
      <span
        data-baglam-sayi
        aria-hidden
        className="text-[11px] leading-none font-medium tabular-nums opacity-80"
      >
        {shortToken(token)}
      </span>
    </span>
  );
}
