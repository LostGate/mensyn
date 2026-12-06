// Katlanabilir bölüm: sade tetikleyici (chevron + başlık + sayaç), açılınca içerik. Native <details>.
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function Folded({
  title,
  count,
  meta,
  open,
  children,
  className,
}: {
  title: React.ReactNode;
  count?: number;
  meta?: React.ReactNode;
  open?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <details className={cn("group", className)} open={open}>
      <summary className="text-muted-foreground hover:text-foreground transition-soft inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-[13px] font-medium transition-colors">
        <ChevronRight
          className="size-3.5 transition-transform duration-(--sure-orta) group-open:rotate-90"
          aria-hidden
        />
        {title}
        {count !== undefined && (
          <span className="text-subtle-foreground font-normal tabular-nums">{count}</span>
        )}
        {meta && <span className="text-subtle-foreground ml-1 font-normal">{meta}</span>}
      </summary>
      <div className="mt-2.5">{children}</div>
    </details>
  );
}
