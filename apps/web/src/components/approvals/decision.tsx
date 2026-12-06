"use client";

// Onay kartı karar çubuğu: Onayla (eyleme göre birleştir / yayınla / gördüm), Düzelt (not →
// uzmana), Reddet (neden → profile). Karar kaydedilir; işlenmesi koordinatörde, sayfa SSE ile tazelenir.
import { Check, PencilLine, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

const t = lazy(() => texts.onaylar);

type Mode = null | "duzelt" | "reddet";
type Decision = "onayla" | "duzelt" | "reddet";

// Karar tıklanınca kart hemen sonuç hâline geçer; kayıt arkadan gider, hata olursa geri alınır.
const result = (k: Decision): { metin: string; simge: typeof Check; renk: string } =>
  ({
    onayla: { metin: t.durum.onaylandi, simge: Check, renk: "text-status-done" },
    duzelt: { metin: t.durum.revizede, simge: PencilLine, renk: "text-foreground-soft" },
    reddet: { metin: t.durum.reddedildi, simge: X, renk: "text-status-error" },
  })[k];

export function ApprovalDecision({
  id,
  eylem: action,
  onDecided,
}: {
  id: string;
  eylem: string;
  /** Karar kaydedildikten sonra (sayfa tazelenmeden önce); Gündem paneli kendini kapatır. */
  onDecided?: (decision: Decision) => void;
}) {
  // bilinmeyen eylem "birleştir" sayılır (düğme metniyle aynı kural); "Gördüm"ün notu yok
  const approvalNote = action in t.onayla ? t.approveNote[action] : t.approveNote.birlestir;
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [not, setNot] = useState("");
  const [given, setGiven] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = given !== null;
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (mode) field.current?.focus();
  }, [mode]);

  const send = async (decision: Decision) => {
    const previousMode = mode;
    setGiven(decision);
    setMode(null);
    setError(null);
    try {
      const res = await fetch(`/api/approval-cards/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(decision === "onayla" ? { decision } : { decision, note: not }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? t.hata);
      }
      setNot("");
      onDecided?.(decision);
      router.refresh();
    } catch (e) {
      // Geri al: karar çubuğu (ve yazılan not) olduğu gibi döner.
      setGiven(null);
      setMode(previousMode);
      setError(e instanceof Error ? e.message : t.hata);
    }
  };

  if (given) {
    const s = result(given);
    const Icon = s.simge;
    return (
      <div className="flex flex-col gap-3" data-testid="onay-karar">
        <p
          role="status"
          className={cn("flex h-9 items-center gap-2 text-[14px] font-medium", s.renk)}
          data-testid="onay-karar-sonuc"
        >
          <Icon className="size-4" aria-hidden />
          {s.metin}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3" data-testid="onay-karar">
      {mode && (
        <div className="flex flex-col gap-2">
          <textarea
            ref={field}
            value={not}
            onChange={(e) => setNot(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && not.trim()) void send(mode);
              if (e.key === "Escape") setMode(null);
            }}
            rows={2}
            placeholder={mode === "duzelt" ? t.fixNote : t.rejectNote}
            className="border-border bg-background focus:border-foreground/40 w-full resize-none rounded-xl border px-3 py-2.5 text-sm outline-none max-sm:text-base"
          />
          <div className="flex justify-end gap-2 mobil:grid mobil:grid-cols-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMode(null)}
              disabled={busy}
              className="mobil:h-11 mobil:rounded-xl"
            >
              {t.giveUp}
            </Button>
            <Button
              variant={mode === "reddet" ? "danger" : "primary"}
              size="sm"
              disabled={busy || !not.trim()}
              onClick={() => void send(mode)}
              className={cn(
                "mobil:h-11 mobil:rounded-xl",
                mode === "reddet" && "border-status-error/30 border",
              )}
            >
              {mode === "duzelt" ? t.duzelt : t.reddet} · {t.gonder}
            </Button>
          </div>
        </div>
      )}
      {!mode && (
        // Telefon: birincil eylem tam genişlikte ve başparmak hizasında, ikinciller altında iki eşit sütun.
        <div className="flex flex-wrap items-center gap-2 mobil:grid mobil:grid-cols-2">
          <Button
            variant="primary"
            size="lg"
            disabled={busy}
            onClick={() => void send("onayla")}
            className="mobil:col-span-2 mobil:h-12 mobil:rounded-xl mobil:text-[15px]"
          >
            <Check className="size-4" aria-hidden />
            {t.onayla[action] ?? t.onayla.birlestir}
          </Button>
          <Button
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => setMode("duzelt")}
            className="mobil:h-11 mobil:rounded-xl"
          >
            <PencilLine className="size-4" strokeWidth={2} aria-hidden />
            {t.duzelt}
          </Button>
          <Button
            variant="danger"
            size="lg"
            disabled={busy}
            onClick={() => setMode("reddet")}
            className="mobil:h-11 mobil:rounded-xl"
          >
            <X className="size-4" aria-hidden />
            {t.reddet}
          </Button>
        </div>
      )}
      {!mode && approvalNote && (
        <p className="text-muted-foreground -mt-1 text-[13px]" data-onay-notu>
          {approvalNote}
        </p>
      )}
      {error && <p className="text-status-error text-[13px]">{error}</p>}
    </div>
  );
}
