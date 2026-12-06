"use client";

// Görev boyutu: etikete tıklayınca gerekçe satırı ve (yürütmeden önce) elle değiştirme.
// Asıl denetimi koordinatör yapar (`boyut` komutu); buradaki durum listesi yalnızca kolaylık içindir.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { TASK_SIZES, type TaskSize, type TaskStatus } from "@workspace/shared";
import { sizeLabel, texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

const RESIZABLE: TaskStatus[] = ["planlama", "plan_onayi", "kuyruk", "duraklatildi"];

export interface SizeControlProps {
  taskId: string;
  size: TaskSize;
  reason: string | null;
  status: TaskStatus;
  /** Duraklatılmış görevin döneceği durum; yürütme başladıysa değişiklik kapalı. */
  resumeStatus: TaskStatus | null;
  commandPending: boolean;
}

export function SizeControl({
  taskId,
  size,
  reason,
  status,
  resumeStatus,
  commandPending,
}: SizeControlProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effective = status === "duraklatildi" ? resumeStatus : status;
  const editable =
    RESIZABLE.includes(status) && effective !== null && RESIZABLE.includes(effective);

  const choose = async (next: TaskSize) => {
    if (next === size) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}/command`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "boyut", text: next }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? texts.intervention.hata);
      }
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : texts.intervention.hata);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={reason ?? undefined}
        className="basilir hover:text-foreground underline-offset-4 hover:underline"
        aria-expanded={open}
      >
        {sizeLabel[size]}
      </button>
      {open && (
        <span className="bg-background border-border absolute top-7 left-0 z-10 flex w-80 flex-col gap-3 rounded-2xl border p-4 text-[13px]">
          <span className="text-foreground font-medium">{texts.intervention.sizeTitle}</span>
          {reason && <span className="text-muted-foreground leading-relaxed">{reason}</span>}
          {editable ? (
            <>
              <span className="flex gap-1.5">
                {TASK_SIZES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={busy || commandPending}
                    onClick={() => void choose(s)}
                    className={cn(
                      "basilir border-border flex-1 rounded-full border px-3 py-1.5 transition-colors disabled:opacity-50",
                      s === size
                        ? "bg-foreground text-background border-transparent"
                        : "hover:bg-muted",
                    )}
                  >
                    {sizeLabel[s]}
                  </button>
                ))}
              </span>
              <span className="text-subtle-foreground text-xs">
                {texts.intervention.sizeDescription}
              </span>
            </>
          ) : (
            <span className="text-subtle-foreground text-xs">{texts.intervention.sizeLocked}</span>
          )}
          {error && <span className="text-status-error text-xs">{error}</span>}
        </span>
      )}
    </span>
  );
}
