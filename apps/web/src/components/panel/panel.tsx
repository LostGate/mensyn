// Panel sayfası zemini (Durum, Teslimler): uygulama zemini üzerinde tam yükseklik. Kartlar ve
// grafikler ortak panel bileşenlerinden (kpi-card, chart-card, charts, empty-state).
import { cn } from "@/lib/utils";

export function PanelPage({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={cn("bg-panel-bg min-h-full flex-1", className)}>{children}</div>;
}
