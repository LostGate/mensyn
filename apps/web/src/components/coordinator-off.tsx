"use client";
// Koordinatör kapalıyken sayfa üstündeki band: sade cümle + tek "Yeniden başlat" düğmesi.
// Betik yolu ya da komut gösterilmez; düğme servisleri arka planda yeniden açar.
import { useState } from "react";
import { lazy } from "@/lib/language";
import { texts } from "@/lib/strings";
import { Notice } from "./notice";
import { Button } from "./ui/button";

const t = lazy(() => texts.health);

export function CoordinatorClosed() {
  const [status, setStatus] = useState<"bos" | "basliyor" | "olmadi">("bos");
  const start = async () => {
    setStatus("basliyor");
    try {
      const r = await fetch("/api/coordinator/start", { method: "POST" });
      if (!r.ok) setStatus("olmadi");
      // Başarılıysa servisler kalkınca sayfa yenilenir (canli-yenile); düğme "Başlatılıyor…" kalır.
    } catch {
      setStatus("olmadi");
    }
  };
  return (
    <Notice
      tone="waiting"
      detail={status === "olmadi" ? t.startFailed : undefined}
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={status === "basliyor"}
          onClick={() => void start()}
          data-koordinator-baslat
        >
          {status === "basliyor" ? t.starting : t.restart}
        </Button>
      }
    >
      {t.noCoordinator}
    </Notice>
  );
}
