"use client";

// Onay kartının karar çubuğu: altta yapışık, tek birincil eylem (Onayla / İzin ver), Revize et ve Reddet.
// Sınır onayında yalnızca İzin ver / Reddet.
import { Check, PencilLine, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ApprovalKind } from "@workspace/shared";
import { cn } from "@/lib/utils";
import { texts } from "@/lib/strings";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

type Mode = "idle" | "revize" | "reddet";
type Decision = "onaylandi" | "revize" | "reddedildi";

// Karar tıklanınca çubuk hemen sonuç hâline geçer; kayıt arkadan gider, hata olursa geri alınır.
const result = (d: Decision): { metin: string; simge: typeof Check; renk: string } =>
  ({
    onaylandi: { metin: texts.onaylar.durum.onaylandi, simge: Check, renk: "text-status-done" },
    revize: {
      metin: texts.onaylar.durum.revizede,
      simge: PencilLine,
      renk: "text-foreground-soft",
    },
    reddedildi: { metin: texts.onaylar.durum.reddedildi, simge: X, renk: "text-status-error" },
  })[d];

export function ApprovalDecision({ id, kind }: { id: string; kind: ApprovalKind }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [note, setNote] = useState("");
  const [given, setGiven] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = given !== null;
  const isLimit = kind === "sinir";

  const decide = async (decision: Decision) => {
    setGiven(decision);
    setError(null);
    try {
      const res = await fetch(`/api/approvals/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, ...(note.trim() ? { note: note.trim() } : {}) }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? texts.onay.hata);
      }
      router.push("/");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : texts.onay.hata);
      setGiven(null);
    }
  };

  if (given) {
    const s = result(given);
    const Icon = s.simge;
    return (
      <div className="bg-background sticky bottom-0 mt-auto border-t">
        <p
          role="status"
          className={cn(
            "mx-auto flex h-[72px] w-full max-w-3xl items-center gap-2 px-6 text-[14px] font-medium mobil:px-4",
            s.renk,
          )}
        >
          <Icon className="size-4" strokeWidth={2.25} aria-hidden />
          {s.metin}
        </p>
      </div>
    );
  }

  return (
    <div className="bg-background sticky bottom-0 mt-auto border-t">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-4 mobil:gap-2 mobil:px-4 mobil:py-3">
        {mode !== "idle" && (
          <Textarea
            autoFocus
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              mode === "revize"
                ? texts.onay.reviseNote
                : isLimit
                  ? texts.onay.rejectionNoteLimit
                  : texts.onay.rejectionNote
            }
          />
        )}
        {error && <p className="text-status-error text-sm">{error}</p>}
        {/* Telefon: birincil eylem tam genişlik, ikinciller altında iki eşit sütun; sonuç notu üstte. */}
        <div className="flex flex-wrap items-center gap-2 mobil:grid mobil:grid-cols-2">
          {mode === "idle" ? (
            <>
              <Button
                variant="primary"
                size="lg"
                disabled={busy}
                onClick={() => void decide("onaylandi")}
                className="mobil:col-span-2 mobil:h-12 mobil:rounded-xl mobil:text-[15px]"
              >
                <Check aria-hidden />
                {isLimit ? texts.onay.allow : texts.onay.onayla}
              </Button>
              {!isLimit && (
                <Button
                  variant="outline"
                  size="lg"
                  disabled={busy}
                  onClick={() => setMode("revize")}
                  className="mobil:h-11 mobil:rounded-xl"
                >
                  <PencilLine aria-hidden />
                  {texts.onay.revize}
                </Button>
              )}
              <Button
                variant="ghost"
                size="lg"
                disabled={busy}
                onClick={() => setMode("reddet")}
                className={cn(
                  "hover:text-status-error mobil:h-11 mobil:rounded-xl mobil:border",
                  isLimit && "mobil:col-span-2",
                )}
              >
                <X aria-hidden />
                {texts.onay.reddet}
              </Button>
              {texts.onay.afterApproval[kind] && (
                <p className="text-subtle-foreground ml-auto max-w-sm text-right text-xs leading-snug mobil:order-first mobil:col-span-2 mobil:ml-0 mobil:max-w-none mobil:text-left">
                  {texts.onay.afterApproval[kind]}
                </p>
              )}
            </>
          ) : (
            <>
              <Button
                variant={mode === "reddet" ? "danger" : "primary"}
                size="lg"
                disabled={busy || (mode === "revize" && !note.trim())}
                onClick={() => void decide(mode === "revize" ? "revize" : "reddedildi")}
                className="mobil:order-last mobil:h-11 mobil:rounded-xl"
              >
                {mode === "revize" ? texts.onay.revize : texts.onay.reddet}
              </Button>
              <Button
                variant="ghost"
                size="lg"
                disabled={busy}
                onClick={() => {
                  setMode("idle");
                  setNote("");
                }}
                className="mobil:h-11 mobil:rounded-xl"
              >
                {texts.onay.giveUp}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
