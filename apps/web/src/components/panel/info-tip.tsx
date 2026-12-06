// Bilgi ipucu: küçük (i) ikonu; üzerine gelince ya da odaklanınca kısa açıklama açılır (dipnotlar).
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

export function InfoTip({
  children,
  label,
  align = "right",
}: {
  children: React.ReactNode;
  label: string;
  align?: "left" | "right";
}) {
  return (
    <span className="group/tip relative inline-flex">
      <button
        type="button"
        aria-label={label}
        className="text-subtle-foreground hover:text-foreground focus-visible:text-foreground inline-flex size-6 items-center justify-center rounded-md transition-colors outline-none"
      >
        <Info className="size-3.5" strokeWidth={2} aria-hidden />
      </button>
      <span
        role="tooltip"
        className={cn(
          "border-panel-line bg-panel-card text-muted-foreground pointer-events-none invisible absolute top-full z-20 mt-2 w-72 rounded-lg border p-3 text-xs leading-relaxed opacity-0 shadow-[var(--shadow-pop)] transition-opacity",
          "group-focus-within/tip:visible group-focus-within/tip:opacity-100 group-hover/tip:visible group-hover/tip:opacity-100",
          align === "right" ? "right-0" : "left-0",
        )}
      >
        {children}
      </span>
    </span>
  );
}
