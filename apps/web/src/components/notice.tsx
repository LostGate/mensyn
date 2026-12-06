// Sayfa üstü bildirim şeridi: sağlık uyarısı, güncelleme durumu. İnce, tek satır, renk yalnızca durumda.
import { AlertTriangle, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

export function Notice({
  tone,
  children,
  detail,
  action,
}: {
  tone: "waiting" | "error" | "idle";
  children: React.ReactNode;
  detail?: string;
  /** sağda tek eylem düğmesi (ör. "Yeniden başlat") */
  action?: React.ReactNode;
}) {
  const Icon = tone === "error" ? AlertTriangle : tone === "waiting" ? AlertTriangle : RefreshCw;
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]",
        action && "items-center py-2",
        tone === "error" && "border-status-error/30 text-status-error",
        tone === "waiting" && "border-status-waiting/40 text-foreground",
        tone === "idle" && "text-muted-foreground",
      )}
      role="status"
    >
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          !action && "mt-0.5",
          tone === "waiting" && "text-status-waiting",
          tone === "idle" && "text-subtle-foreground",
        )}
        aria-hidden
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium">{children}</span>
        {detail && <span className="text-muted-foreground text-xs">{detail}</span>}
      </span>
      {action && <span className="ml-auto shrink-0">{action}</span>}
    </div>
  );
}
