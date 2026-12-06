"use client";

// Kenar çubuğunda "Çekirdek değiştirilmiş · Temiz sürüme dön" (Mensyn kullanıcı kurulumu): çalışan
// dosyalar imzalı sürümden farklıysa Güncelle düğmesinin yerinde görünür. Tek basış geri yüklemeyi ister;
// koordinatör uygun anda betiği başlatır (servisler kısa süre yeniden başlar).
import { useState } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { installText } from "@/lib/strings-install";
import { cn } from "@/lib/utils";

export function CoreWarning({
  compact = false,
  restoring = false,
}: {
  compact?: boolean;
  restoring?: boolean;
}) {
  const t = installText;
  const [sent, setSent] = useState(false);
  const busy = sent || restoring;
  const restore = async () => {
    setSent(true);
    try {
      await fetch("/api/update", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "restore" }),
      });
    } catch {
      setSent(false);
    }
  };
  const Icon = busy ? Loader2 : ShieldAlert;
  return (
    <button
      type="button"
      onClick={busy ? undefined : () => void restore()}
      disabled={busy}
      data-cekirdek-uyari={busy ? "donuluyor" : "degismis"}
      title={busy ? t.sidebarRestoring : t.sidebarHint}
      aria-label={busy ? t.sidebarRestoring : `${t.sidebarModified} · ${t.sidebarRestore}`}
      className={cn(
        "basilir transition-soft flex min-h-9 w-full items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-left text-[13px] leading-snug transition-colors",
        "collapsed:min-h-0 collapsed:h-9 collapsed:w-9 collapsed:justify-center collapsed:px-0 collapsed:py-0",
        busy ? "bg-sidebar cursor-default" : "bg-card hover:bg-sidebar-hover",
        compact && "min-h-0 h-8 w-auto px-2 py-0",
      )}
    >
      <Icon
        className={cn(
          "size-[18px] shrink-0",
          busy ? "text-muted-foreground animate-spin" : "text-status-waiting",
        )}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className={cn("collapsed:hidden min-w-0 flex-1", compact && "sr-only")}>
        {busy ? (
          <span className="text-muted-foreground block truncate">{t.sidebarRestoring}</span>
        ) : (
          <>
            <span className="text-muted-foreground block truncate">{t.sidebarModified}</span>
            <span className="text-foreground block truncate font-medium">{t.sidebarRestore}</span>
          </>
        )}
      </span>
    </button>
  );
}
