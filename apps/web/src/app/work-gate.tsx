"use client";
// Çalışma kapısı: Workspace arayüzü (Electron penceresi ya da telefondaki sayfa) görünürken dakikada
// bir `api/kapi`ya damga gönderir. Bilgisayar açılınca ekip bu damga gelene dek işe başlamaz
// (coordinator/src/calisma-kapisi.ts). Görünmez sekme damga göndermez. Görünümü yoktur.
import { useEffect } from "react";

const INTERVAL_MS = 60_000;

export function WorkGate() {
  useEffect(() => {
    const source =
      typeof navigator !== "undefined" && /Electron/.test(navigator.userAgent)
        ? "masaustu"
        : "tarayici";
    const send = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/gate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source }),
        keepalive: true,
      }).catch(() => {});
    };
    send();
    const t = setInterval(send, INTERVAL_MS);
    document.addEventListener("visibilitychange", send);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", send);
    };
  }, []);
  return null;
}
