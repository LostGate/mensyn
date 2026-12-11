"use client";

// Görev müdahale düğmeleri (PLAN 8 ekran 3): Duraklat, Devam et, Yönlendir, İptal, Yeniden dene.
// Hangi düğmenin görüneceği yalnızca kolaylık içindir; asıl denetimi koordinatör yapar.
import { Ban, Pause, Play, RotateCcw, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { TaskCommandKind, TaskStatus } from "@workspace/shared";
import { texts } from "@/lib/strings";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Textarea } from "./ui/textarea";

const PAUSABLE: TaskStatus[] = ["kuyruk", "yurutme", "kalite_kontrol", "netlestirme", "planlama"];
const TERMINAL: TaskStatus[] = ["kapandi", "iptal"];
const NO_REDIRECT: TaskStatus[] = [...TERMINAL, "karar", "plan_onayi"];

export interface TaskControlsProps {
  taskId: string;
  status: TaskStatus;
  pending: TaskCommandKind | null;
  lastRejected: string | null;
}

export function TaskControls({ taskId, status, pending, lastRejected }: TaskControlsProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "yonlendir" | "iptal">("idle");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (TERMINAL.includes(status)) return null;

  const send = async (kind: TaskCommandKind, body?: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}/command`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, ...(body ? { text: body } : {}) }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? texts.intervention.hata);
      }
      setMode("idle");
      setText("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : texts.intervention.hata);
    } finally {
      setBusy(false);
    }
  };

  const disabled = busy || pending !== null;

  // Boşta düğmeler sade bir satırdır; talimat yazarken veya iptali onaylarken kart olarak açılır.
  const Container = mode === "idle" ? "div" : Card;
  return (
    <Container className={mode === "idle" ? "flex flex-col gap-2" : "flex flex-col gap-3 p-4"}>
      {mode === "yonlendir" && (
        <Textarea
          autoFocus
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={texts.intervention.instructionPlaceholder}
        />
      )}
      {mode === "iptal" && (
        <p className="text-sm leading-relaxed">{texts.intervention.cancelApproval}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {mode === "idle" && (
          <>
            {status === "duraklatildi" && (
              <Button
                variant="primary"
                size="sm"
                disabled={disabled}
                onClick={() => void send("devam")}
              >
                <Play aria-hidden />
                {texts.intervention.devam}
              </Button>
            )}
            {status === "engellendi" && (
              <Button
                variant="primary"
                size="sm"
                disabled={disabled}
                onClick={() => void send("yeniden_dene")}
              >
                <RotateCcw aria-hidden />
                {texts.intervention.retry}
              </Button>
            )}
            {PAUSABLE.includes(status) && (
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => void send("duraklat")}
              >
                <Pause aria-hidden />
                {texts.intervention.duraklat}
              </Button>
            )}
            {!NO_REDIRECT.includes(status) && (
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => setMode("yonlendir")}
              >
                <Send aria-hidden />
                {texts.intervention.yonlendir}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setMode("iptal")}
              className="hover:text-status-error"
            >
              <Ban aria-hidden />
              {texts.intervention.iptal}
            </Button>
          </>
        )}
        {mode === "yonlendir" && (
          <>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !text.trim()}
              onClick={() => void send("yonlendir", text.trim())}
            >
              {texts.intervention.gonder}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setMode("idle")}>
              {texts.intervention.giveUp}
            </Button>
            <span className="text-muted-foreground ml-auto text-xs">
              {status === "yurutme"
                ? texts.intervention.redirectOngoing
                : texts.intervention.redirectNext}
            </span>
          </>
        )}
        {mode === "iptal" && (
          <>
            <Button variant="danger" size="sm" disabled={busy} onClick={() => void send("iptal")}>
              {texts.intervention.cancel}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setMode("idle")}>
              {texts.intervention.giveUp}
            </Button>
          </>
        )}
      </div>
      {pending && (
        <p className="text-shimmer text-xs font-medium">{texts.intervention.forwarded(pending)}</p>
      )}
      {!pending && lastRejected && <p className="text-status-error text-xs">{lastRejected}</p>}
      {error && <p className="text-status-error text-xs">{error}</p>}
    </Container>
  );
}
