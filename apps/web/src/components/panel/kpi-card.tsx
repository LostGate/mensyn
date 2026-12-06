// KPI kartı: küçük etiket (ikon kutusuz), ince ve büyük rakam, önceki döneme göre fark rozeti ve
// sağ altta mini sparkline. `children` ile rakamın yerine özel içerik (ör. kota halkası) konabilir.
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { select, percent } from "@/lib/language";
import { cn } from "@/lib/utils";
import { Sparkline } from "./charts";
import { panelSurface, toneText, type Tone } from "./tone";

export interface KpiDelta {
  /** Önceki döneme göre yüzde değişim; null = karşılaştırılamaz (önceki dönem 0, şimdi > 0). */
  percent: number | null;
  /** "önceki 7 güne göre" gibi kısa açıklama (rozetin title'ı). */
  label: string;
  /** Artış kötü mü (ör. maliyet, hata)? Renk anlamını çevirir. */
  upIsBad?: boolean;
}

export function deltaPercent(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

export function KpiCard({
  label,
  icon,
  value,
  unit,
  sub,
  delta,
  spark,
  tone = "teal",
  compact = false,
  className,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  value?: string;
  unit?: string;
  sub?: React.ReactNode;
  delta?: KpiDelta;
  spark?: number[];
  tone?: Tone;
  /** Dar alanlar (ör. ofis üye kartı): daha küçük dolgu ve rakam. */
  compact?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        panelSurface,
        "flex min-w-0 flex-col",
        compact ? "gap-2 p-3.5" : "gap-4 p-5",
        className,
      )}
    >
      <div className="text-muted-foreground flex min-h-6 items-center gap-2 text-[13px]">
        {icon && <span className={cn("[&>svg]:size-4", toneText[tone])}>{icon}</span>}
        <span className="truncate">{label}</span>
        {delta && <DeltaBadge delta={delta} />}
      </div>
      {children ?? (
        <div className="flex items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <span
              className={cn(
                "leading-none font-light tracking-[-0.03em] tabular-nums",
                compact ? "text-[22px] whitespace-nowrap" : "text-[34px]",
              )}
            >
              {value}
              {unit && (
                <span className="text-muted-foreground ml-1.5 text-[14px] font-normal tracking-normal">
                  {unit}
                </span>
              )}
            </span>
            {sub && <span className="text-subtle-foreground truncate text-xs">{sub}</span>}
          </div>
          {spark && spark.length > 1 && (
            <div className={cn("w-28 shrink-0", toneText[tone])}>
              <Sparkline values={spark} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function DeltaBadge({ delta }: { delta: KpiDelta }) {
  const p = delta.percent;
  const flat = p === 0;
  const up = p === null || p > 0;
  const good = flat ? null : up !== Boolean(delta.upIsBad);
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      title={delta.label}
      className={cn(
        "ml-auto inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
        good === null && "bg-panel-raised text-muted-foreground",
        good === true &&
          "text-pastel-mint bg-[color-mix(in_oklch,var(--pastel-mint)_14%,transparent)]",
        good === false &&
          "text-pastel-rose bg-[color-mix(in_oklch,var(--pastel-rose)_14%,transparent)]",
      )}
    >
      <Icon className="size-3" strokeWidth={2.25} aria-hidden />
      {p === null ? select("yeni", "new") : percent(Math.abs(p))}
    </span>
  );
}
