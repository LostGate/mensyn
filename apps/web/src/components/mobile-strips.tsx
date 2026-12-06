"use client";

// Telefon üst şeridinin altındaki ince bildirim satırları (yalnız telefonda, gerektiğinde):
// 1) Bağlantı yok: telefon çevrimdışıyken.
// 2) Davet: iPhone Safari'de "ana ekrana ekle" ipucu; ana ekrandan açılmışsa "bildirimleri aç".
//    iOS'ta web bildirimi yalnız ana ekrana eklenmiş uygulamada ve kullanıcı dokunuşuyla açılır.
//    Kapatılan davet bir daha gösterilmez (localStorage).
import { Bell, Share, WifiOff, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { phoneTexts as t } from "@/lib/strings";
import { openNotifications } from "./push-toggle";
import { isInstalled } from "./pwa-register";

const CLOSED = "ws-telefon-davet";

type Invite = "ekle" | "bildirim" | null;
type Status = "bos" | "calisiyor" | "engelli" | "hata";

function onlineSubscriber(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

function isClosed(type: string): boolean {
  try {
    return (localStorage.getItem(CLOSED) ?? "").split(",").includes(type);
  } catch {
    return false;
  }
}

/** Hangi davet gösterilecek (yalnız tarayıcıda; karar cihazın o anki yeteneğine göre). */
async function selectInvite(): Promise<Invite> {
  const installed = isInstalled();
  // iPhone/iPad Safari sekmesi: push yok, önce ana ekrana eklenmeli. Yönerge iOS'a özgü olduğu
  // için burada cihaz adına bakılır (dokunmatik tespiti için değil).
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!installed) return ios && !isClosed("ekle") ? "ekle" : null;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return null;
  if (Notification.permission !== "default" || isClosed("bildirim")) return null;
  const record = await navigator.serviceWorker.ready;
  return (await record.pushManager.getSubscription()) ? null : "bildirim";
}

export function MobileLanes() {
  const online = useSyncExternalStore(
    onlineSubscriber,
    () => navigator.onLine,
    () => true,
  );
  const [invite, setInvite] = useState<Invite>(null);
  const [status, setStatus] = useState<Status>("bos");

  useEffect(() => {
    let cancel = false;
    void selectInvite()
      .then((d) => {
        if (!cancel) setInvite(d);
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, []);

  const close = () => {
    if (!invite) return;
    try {
      const previous = (localStorage.getItem(CLOSED) ?? "").split(",").filter(Boolean);
      localStorage.setItem(CLOSED, [...new Set([...previous, invite])].join(","));
    } catch {
      // gizli pencere: yalnız bu oturumda kapanır
    }
    setInvite(null);
  };

  const openUp = async () => {
    setStatus("calisiyor");
    const result = await openNotifications();
    if (result === "acik") setInvite(null);
    else setStatus(result);
  };

  if (online && !invite) return null;

  return (
    <div className="hidden shrink-0 flex-col mobil:flex [@media(max-height:540px)]:hidden">
      {!online && (
        <p
          role="status"
          className="bg-muted text-foreground-soft flex min-h-9 items-center gap-2 px-4 py-2 text-[13px] leading-snug"
        >
          <WifiOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          {t.noConnection}
        </p>
      )}
      {invite && (
        <div className="animate-fade-in flex items-start gap-3 border-b py-2 pr-1 pl-4">
          <span className="bg-muted text-foreground-soft mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-lg">
            {invite === "ekle" ? (
              <Share className="size-4" strokeWidth={1.75} aria-hidden />
            ) : (
              <Bell className="size-4" strokeWidth={1.75} aria-hidden />
            )}
          </span>
          <div className="min-w-0 flex-1 py-1">
            <p className="text-[14px] leading-5 font-medium">
              {invite === "ekle" ? t.addTitle : t.notificationTitle}
            </p>
            <p
              className={
                status === "engelli" || status === "hata"
                  ? "text-status-error text-[13px] leading-snug"
                  : "text-muted-foreground text-[13px] leading-snug"
              }
              role={status === "engelli" || status === "hata" ? "alert" : undefined}
            >
              {invite === "ekle"
                ? t.addDescription
                : status === "engelli"
                  ? t.notificationBlocked
                  : status === "hata"
                    ? t.notificationError
                    : t.notificationDescription}
            </p>
          </div>
          {invite === "bildirim" && status !== "engelli" && (
            <button
              type="button"
              onClick={() => void openUp()}
              disabled={status === "calisiyor"}
              className="bg-foreground text-background mt-0.5 inline-flex h-9 shrink-0 items-center rounded-lg px-4 text-[14px] font-medium disabled:opacity-50"
            >
              {status === "calisiyor" ? t.notificationOpening : t.openNotification}
            </button>
          )}
          <button
            type="button"
            onClick={close}
            aria-label={t.kapat}
            className="text-muted-foreground inline-flex size-11 shrink-0 items-center justify-center"
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
