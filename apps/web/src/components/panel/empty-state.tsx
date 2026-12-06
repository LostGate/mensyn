// Boş durum: verinin geleceği şekli soluk bir örnek grafikle gösterir (iskelet), üstünde kısa
// başlık ve açıklama. Düz "veri yok" metni yerine kullanılır.
import { cn } from "@/lib/utils";

export type EmptyVariant = "bars" | "donut" | "list" | "line";

const BARS = [38, 54, 30, 66, 48, 72, 42, 58, 34, 62, 50, 70];
const LINE = "M0,46 C18,40 30,22 52,28 S88,44 110,30 S150,12 172,20 S206,34 240,16";

function Ghost({ variant }: { variant: EmptyVariant }) {
  if (variant === "bars")
    return (
      <div className="flex h-full items-end gap-[6px] px-2">
        {BARS.map((h, i) => (
          <div
            key={i}
            className="bg-panel-raised flex-1 rounded-t-[3px]"
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
    );
  if (variant === "donut")
    return (
      <div className="flex h-full items-center justify-center gap-6">
        <div className="border-panel-raised size-28 rounded-full border-[12px]" />
        <div className="flex flex-col gap-2.5">
          {[72, 54, 40].map((w) => (
            <div key={w} className="flex items-center gap-2">
              <span className="bg-panel-raised size-2 rounded-full" />
              <span className="bg-panel-raised h-2 rounded-full" style={{ width: w }} />
            </div>
          ))}
        </div>
      </div>
    );
  if (variant === "line")
    return (
      <svg
        viewBox="0 0 240 60"
        preserveAspectRatio="none"
        className="text-panel-raised h-full w-full"
      >
        <path d={`${LINE}L240,60L0,60Z`} fill="currentColor" opacity="0.6" />
        <path
          d={LINE}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  return (
    <div className="flex h-full flex-col justify-center gap-3.5">
      {[88, 70, 80, 56].map((w, i) => (
        <div key={i} className="flex items-center gap-3">
          <span className="bg-panel-raised size-6 shrink-0 rounded-md" />
          <span className="bg-panel-raised h-2 rounded-full" style={{ width: `${w}%` }} />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  variant = "bars",
  height = 200,
  className,
}: {
  title: string;
  hint?: string;
  variant?: EmptyVariant;
  height?: number;
  className?: string;
}) {
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ height }}>
      <div className="absolute inset-0 opacity-70 [mask-image:linear-gradient(to_bottom,black_25%,transparent)]">
        <Ghost variant={variant} />
      </div>
      <div className="relative flex h-full flex-col items-center justify-center gap-1 px-6 text-center">
        <span className="bg-panel-card/85 rounded-md px-2 text-[13px] font-medium">{title}</span>
        {hint && (
          <span className="bg-panel-card/85 text-subtle-foreground max-w-xs rounded-md px-2 text-xs leading-relaxed">
            {hint}
          </span>
        )}
      </div>
    </div>
  );
}
