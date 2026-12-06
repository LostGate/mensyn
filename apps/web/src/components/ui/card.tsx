import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

// Kartlar: 12px köşe, beyaz yüzey, ince yarı saydam kenarlık (Claude Desktop kalıbı).
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-card border bg-card text-card-foreground shadow-card", className)}
      {...props}
    />
  );
}

/** Satır grubu: kenarlıklı kutu içinde ince ayırıcılarla ayrılmış satırlar (liste görünümü). */
export function Group({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-card divide-y overflow-hidden border bg-card", className)}
      {...props}
    />
  );
}

export function SectionTitle({
  children,
  count,
  action,
  className,
}: {
  children: React.ReactNode;
  count?: number;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-2.5 flex items-center gap-2 px-1", className)}>
      <h2 className="text-[13px] font-medium">{children}</h2>
      {count !== undefined && count > 0 && (
        <span className="text-subtle-foreground text-[13px] tabular-nums">{count}</span>
      )}
      {action && <span className="ml-auto">{action}</span>}
    </div>
  );
}

/** Boş durum: kenarlıklı kutu içinde ortalanmış kısa metin. */
export function Empty({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "rounded-card text-subtle-foreground border border-dashed px-5 py-8 text-center text-sm",
        className,
      )}
    >
      {children}
    </div>
  );
}
