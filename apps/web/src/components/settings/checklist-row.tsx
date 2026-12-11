"use client";
// Ayarlar > Ekip: ilk açılış kontrol listesini ana ekranda yeniden gösterir (bayrak "active").
// Liste hepsi hazırsa ana ekranda kısa bir "hazır" anıyla yine kendiliğinden kapanır.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { checklistText } from "@/lib/strings-checklist";
import { Row } from "./controls";

export function ChecklistRow() {
  const t = checklistText.settings;
  const [state, setState] = useState<"idle" | "busy" | "shown">("idle");
  const show = async () => {
    setState("busy");
    try {
      const r = await fetch("/api/setup-checklist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "show" }),
      });
      setState(r.ok ? "shown" : "idle");
    } catch {
      setState("idle");
    }
  };
  return (
    <Row label={t.label} hint={t.hint}>
      {state === "shown" ? (
        <span className="text-subtle-foreground text-[13px]">{t.shown}</span>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={state === "busy"}
          onClick={() => void show()}
          data-kurulum-listesi-goster
        >
          {t.show}
        </Button>
      )}
    </Row>
  );
}
