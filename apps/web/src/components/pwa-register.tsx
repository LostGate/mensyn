"use client";

// Uygulama kabuğunun istemci tarafı: servis çalışanını her sayfada kaydeder (bağlantı yok kabuğu ve
// bildirimler push düğmesine basılmadan da hazır olsun) ve bildirime dokununca servis çalışanının
// istediği sayfaya uygulama yeniden yüklenmeden geçer. <html data-kurulu> ana ekrandan açılışı işaretler.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Ana ekrana eklenmiş uygulama olarak mı açıldı (iOS: navigator.standalone). */
export function isInstalled(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function PwaRecord() {
  const router = useRouter();

  useEffect(() => {
    if (isInstalled()) document.documentElement.dataset.kurulu = "";
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    const message = (e: MessageEvent) => {
      const data = e.data as { tip?: string; url?: string } | null;
      // Yalnız uygulama içi yol (aynı köken) kabul edilir.
      if (data?.tip === "git" && typeof data.url === "string" && /^\/(?!\/)/.test(data.url)) {
        router.push(data.url);
      }
    };
    navigator.serviceWorker.addEventListener("message", message);
    return () => navigator.serviceWorker.removeEventListener("message", message);
  }, [router]);

  return null;
}
