"use client";
// Kenar çubuğunda ayrı masaüstü uygulamasını açan giriş (liste: lib/external-app.ts). Sayfa değil: bu bilgisayarda
// uygulamayı başlatır ya da açıksa öne getirir.
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

export function ExternalAppButton({
  ad: name,
  label,
  title,
  missingMessage,
  icon,
}: {
  ad: string;
  label: string;
  title: string;
  missingMessage: string;
  icon: React.ReactNode;
}) {
  const [status, setStatus] = useState<"bos" | "aciliyor" | "yok">("bos");
  const openUp = async () => {
    setStatus("aciliyor");
    try {
      const r = await fetch(`/api/external-app?name=${encodeURIComponent(name)}`, {
        method: "POST",
      });
      setStatus(r.ok ? "bos" : "yok");
    } catch {
      setStatus("yok");
    }
  };
  return (
    <button
      type="button"
      onClick={() => void openUp()}
      title={status === "yok" ? missingMessage : title}
      data-dis-uygulama={name}
      className={cn(
        "basilir group relative isolate flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px]",
        "collapsed:w-8 collapsed:justify-center collapsed:px-0",
        "text-foreground-soft hover:bg-sidebar-hover hover:text-foreground",
        status === "aciliyor" && "opacity-60",
      )}
    >
      {icon}
      <span className="collapsed:hidden min-w-0 flex-1 truncate">{label}</span>
      <ExternalLink
        className={cn(
          "collapsed:hidden size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-60",
          status === "yok" && "text-status-error opacity-100",
        )}
        aria-hidden
      />
    </button>
  );
}
