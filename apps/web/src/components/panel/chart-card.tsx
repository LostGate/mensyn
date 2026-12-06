// Grafik/liste kartı: başlık + kısa açıklama + sağ üstte aksiyon; gövde serbest.
import { cn } from "@/lib/utils";
import { panelSurface } from "./tone";

export function ChartCard({
  title,
  description,
  action,
  className,
  bodyClassName,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn(panelSurface, "flex min-w-0 flex-col", className)}>
      <header className="flex items-start gap-3 px-5 pt-4 pb-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-[14px] font-medium tracking-tight">{title}</h2>
          {description && <p className="text-subtle-foreground text-xs">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cn("min-w-0 flex-1 px-5 pb-5", bodyClassName)}>{children}</div>
    </section>
  );
}
