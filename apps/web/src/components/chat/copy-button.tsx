"use client";

// Kopyala düğmesi (yanıt altı eylem çubuğu ve kod blokları): tıklayınca kısa süre tik gösterir.
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

export function CopyButton({ text, className }: { text: string; className?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      window.setTimeout(() => setDone(false), 1500);
    } catch {
      // pano izni yok: sessizce geç
    }
  };
  const label = done ? texts.sohbet.copied : texts.sohbet.copy;
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={label}
      title={label}
      className={cn(
        "text-muted-foreground hover:bg-muted hover:text-foreground basilir inline-flex size-7 items-center justify-center rounded-lg",
        className,
      )}
    >
      {done ? (
        <Check className="animate-rozet text-status-done size-3.5" />
      ) : (
        <Copy className="size-3.5" />
      )}
    </button>
  );
}
