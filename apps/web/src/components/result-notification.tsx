"use client";

// Masaüstü bildirimi: yeni sonuç kartı (/api/live "sonuc") gelince Electron'a "Workspace — <iş adı>"
// bildirimi gönderir; tıklanınca pencere ilgili sohbete açılır. Yalnız masaüstü uygulamasında çalışır
// (tarayıcıda köprü yok). Pencere odaktayken ve o sohbet ekrandayken kart zaten göründüğü için
// bildirim gösterilmez; odak başka sayfada ya da başka projedeyse gösterilir.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { liveSubscriber, type ResultEvent } from "@/lib/live-stream";
import { readLastProject, writeLastProject } from "@/lib/last-project";

interface NotificationBridge {
  bildir?: (d: { baslik: string; proje: string | null }) => void;
  onBildirimAc?: (fn: (project: string | null) => void) => () => void;
}

/** Bildirim gösterilsin mi: kart ekranda görünmüyorsa (odak yok, başka sayfa ya da başka proje). */
export function notificationRequired(o: {
  odak: boolean;
  yol: string;
  acikProje: string | null;
  sonucProjesi: string | null;
}): boolean {
  return !(o.odak && o.yol === "/" && o.acikProje === o.sonucProjesi);
}

export function ResultNotification() {
  const router = useRouter();
  useEffect(() => {
    const bridge = (window as { workspaceMasaustu?: NotificationBridge }).workspaceMasaustu;
    if (!bridge?.bildir) return;
    // İlk değer bağlantı anındaki son karttır: bildirilmez, yalnız sonradan gelenler.
    let base: string | null | undefined;
    const release = liveSubscriber("sonuc", (data) => {
      let o: ResultEvent = null;
      try {
        o = JSON.parse(data) as ResultEvent;
      } catch {
        return;
      }
      const id = o?.id ?? null;
      if (base === undefined || id === base || !o) {
        base = id;
        return;
      }
      base = id;
      const required = notificationRequired({
        odak: document.hasFocus(),
        yol: location.pathname,
        acikProje: readLastProject(),
        sonucProjesi: o.project,
      });
      if (required) bridge.bildir?.({ baslik: o.title, proje: o.project });
    });
    const unsubscribeOpen = bridge.onBildirimAc?.((project) => {
      writeLastProject(project);
      router.push(project ? `/?proje=${encodeURIComponent(project)}` : "/");
    });
    return () => {
      release();
      unsubscribeOpen?.();
    };
  }, [router]);
  return null;
}
