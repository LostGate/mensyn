"use client";

// Servis çalışanını kaydeder (uygulama olarak yükleme) ve anlık bildirim aboneliğini açar.
// Durumu ve açma düğmesi Ayarlar > Bildirimler'de (usePushState).
import { useEffect, useState } from "react";
import { shellExtraText } from "@/lib/strings-extra";

type State = "yok" | "kapali" | "acik" | "engelli" | "calisiyor";

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function label(): string {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua)
    ? "iPhone"
    : /Android/.test(ua)
      ? "Android"
      : shellExtraText.desktop;
  const br = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Safari\//.test(ua)
        ? "Safari"
        : shellExtraText.browser;
  return `${os} · ${br}`;
}

export type NotificationResult = "acik" | "engelli" | "hata";

/** İzin ister, abone olur ve aboneliği sunucuya kaydeder. Kullanıcı dokunuşuyla çağrılmalı (iOS şartı). */
export async function openNotifications(): Promise<NotificationResult> {
  try {
    if ((await Notification.requestPermission()) !== "granted") return "engelli";
    const res = await fetch("/api/notifications/key");
    const { publicKey } = (await res.json()) as { publicKey: string };
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64ToBytes(publicKey),
    });
    const record = await fetch("/api/notifications/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...sub.toJSON(), label: label() }),
    });
    return record.ok ? "acik" : "hata";
  } catch {
    return "hata";
  }
}

export type PushState = State;

/** Bu cihazın anlık bildirim durumu (yok = desteklenmiyor) ve açma işlevi. */
export function usePushState(): [State, () => Promise<void>] {
  const [state, setState] = useState<State>("yok");

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    // Kayıt pwa-register.tsx'te (her sayfada); burada hazır olması beklenir.
    void navigator.serviceWorker.ready.then(async (reg) => {
      const sub = await reg.pushManager.getSubscription();
      if (Notification.permission === "denied") setState("engelli");
      else if (sub) setState("acik");
      else setState("kapali");
    });
  }, []);

  const enable = async () => {
    setState("calisiyor");
    const result = await openNotifications();
    setState(result === "hata" ? "kapali" : result);
  };
  return [state, enable];
}
