"use client";

// Durdurma düğmesi (Claude Desktop kalıbı, ölçüldü): akış sürerken yazma kutusunun sağında zeminsiz,
// küçük dolu kare; renk gövde yazısı (koyuda beyaz). Üstüne gelince yalnız hafif zemin belirir.
import { cn } from "@/lib/utils";

export function StopButton({
  onClick,
  etiket: label,
  className,
}: {
  onClick: () => void;
  /** Erişilebilir ad ve ipucu (ör. "Durdur"). */
  etiket: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "basilir text-foreground hover:bg-muted inline-flex size-8 items-center justify-center rounded-lg",
        className,
      )}
    >
      <span className="size-[11px] rounded-[2px] bg-current" aria-hidden />
    </button>
  );
}
