// Bağımlılıksız SVG grafikler (sunucu bileşeni): mini çizgi, yığılmış çubuk zaman serisi, donut.
// Renkler `currentColor` ya da sınıf üzerinden gelir; açık/koyu tema token'larla değişir.
import { cn } from "@/lib/utils";

/** Mini çizgi + altı soluk alan; KPI kartının sağ altında. */
export function Sparkline({
  values,
  className,
  height = 32,
}: {
  values: number[];
  className?: string;
  height?: number;
}) {
  const w = 120;
  const h = height;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const pts = values.map((v, i) => [i * step, h - 2 - (v / max) * (h - 4)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className={cn("h-8 w-full overflow-visible", className)}
      aria-hidden
    >
      <path d={`${line}L${w},${h}L0,${h}Z`} fill="currentColor" opacity="0.12" />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export interface StackSeries {
  id: string;
  /** Dolgu sınıfı (ör. accentClass ya da bg-pastel-*); SVG'de değil div'lerde kullanılır. */
  className: string;
}

/**
 * Yığılmış çubuk zaman serisi (div tabanlı; tema sınıfları doğrudan çalışır). Altta seyrek eksen
 * etiketleri, solda 3 kılavuz çizgisi.
 */
export function StackedBars({
  stacks,
  series,
  labels,
  format,
  height = 200,
}: {
  stacks: Record<string, number>[];
  series: StackSeries[];
  labels: string[];
  format: (v: number) => string;
  height?: number;
}) {
  const totals = stacks.map((s) => Object.values(s).reduce((a, b) => a + b, 0));
  const max = niceMax(Math.max(...totals, 1));
  const every = Math.ceil(labels.length / 8);
  return (
    <div className="flex flex-col gap-2">
      <div className="relative flex gap-3" style={{ height }}>
        <div className="text-subtle-foreground flex w-10 shrink-0 flex-col justify-between text-right text-[11px] tabular-nums">
          {[max, max / 2, 0].map((v) => (
            <span key={v} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">
              {format(v)}
            </span>
          ))}
        </div>
        <div className="relative flex-1">
          {[0, 50, 100].map((p) => (
            <div
              key={p}
              className="border-panel-line absolute inset-x-0 border-t border-dashed"
              style={{ top: `${p}%` }}
            />
          ))}
          <div className="absolute inset-0 flex items-end gap-[3px]">
            {stacks.map((s, i) => (
              <div
                key={i}
                className="group relative flex h-full flex-1 flex-col-reverse"
                title={`${labels[i]} · ${format(totals[i]!)}`}
              >
                {series.map((ser) =>
                  s[ser.id] ? (
                    <div
                      key={ser.id}
                      className={cn(
                        "w-full first:rounded-b-[3px] last:rounded-t-[3px]",
                        ser.className,
                      )}
                      style={{ height: `${(s[ser.id]! / max) * 100}%` }}
                    />
                  ) : null,
                )}
                <div className="bg-foreground/[0.04] absolute inset-0 -z-10 rounded-[3px] opacity-0 transition-opacity group-hover:opacity-100" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="text-subtle-foreground flex gap-[3px] pl-[52px] text-[11px] tabular-nums">
        {labels.map((l, i) => (
          <span key={i} className="flex flex-1 justify-center overflow-visible whitespace-nowrap">
            {i % every === 0 ? l : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

export interface DonutSlice {
  id: string;
  value: number;
  /** Metin rengi sınıfı (stroke = currentColor), ör. "text-accent-blue". */
  className: string;
}

/** Donut: ortada büyük değer ve küçük etiket. */
export function Donut({
  slices,
  center,
  caption,
  size = 152,
}: {
  slices: DonutSlice[];
  center: string;
  caption: string;
  size?: number;
}) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const total = slices.reduce((s, x) => s + x.value, 0) || 1;
  const gap = slices.length > 1 ? 1.5 : 0;
  // Her dilimin başlangıcı: önceki dilimlerin toplam yay uzunluğu.
  const starts = slices.map((_, i) =>
    slices.slice(0, i).reduce((sum, x) => sum + (x.value / total) * c, 0),
  );
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="9" className="stroke-panel-raised" />
        {slices.map((s, i) => (
          <circle
            key={s.id}
            cx="50"
            cy="50"
            r={r}
            fill="none"
            strokeWidth="9"
            stroke="currentColor"
            strokeDasharray={`${Math.max((s.value / total) * c - gap, 0.5)} ${c}`}
            strokeDashoffset={-starts[i]!}
            className={s.className}
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[22px] leading-none font-light tracking-tight tabular-nums">
          {center}
        </span>
        <span className="text-subtle-foreground mt-1 text-[11px]">{caption}</span>
      </div>
    </div>
  );
}

/** Yüzde halkası (kota göstergesi): ince yay, ortada değer. */
export function Ring({
  percent,
  className,
  size = 56,
}: {
  percent: number | null;
  className?: string;
  size?: number;
}) {
  const r = 22;
  const c = 2 * Math.PI * r;
  const p = percent === null ? 0 : Math.min(Math.max(percent, 0), 100);
  return (
    <svg
      viewBox="0 0 50 50"
      style={{ width: size, height: size }}
      className="shrink-0 -rotate-90"
      aria-hidden
    >
      <circle cx="25" cy="25" r={r} fill="none" strokeWidth="4" className="stroke-panel-raised" />
      {percent !== null && (
        <circle
          cx="25"
          cy="25"
          r={r}
          fill="none"
          strokeWidth="4"
          strokeLinecap="round"
          stroke="currentColor"
          strokeDasharray={`${(p / 100) * c} ${c}`}
          className={className}
        />
      )}
    </svg>
  );
}

/** Eksen üst sınırı: 1-2-5 × 10^n'e yuvarlar. */
export function niceMax(v: number): number {
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp;
}
