"use client";

// Masaüstü bildirimi: kullanıcıyı bekleyen yeni bir şey (çalışanın sorusu ya da soru kartı, takılı izin
// istemi, koordinatörün sorusu/izni, onay kartı; lib/toplanti-veri.ts) gelince Electron'a ne beklendiğini
// söyleyen tek satır gider ("Luna izin istiyor: npm install", "Luna soruyor: …"; özet yoksa "Luna
// cevabınızı bekliyor"). Özet temizlenir: ham terminal metni, kutu/blok karakteri, afiş girmez
// (@workspace/shared anlamliOzet). Tıklanınca pencere öne gelir (SonucBildirimi'nin bildirim-ac yolu,
// açık proje korunur). Aynı bekleyen bir kez bildirilir; aynı metin 10 dakika içinde yinelenmez (istem
// kalkıp yeniden görünse de); sayfa açıldığında zaten bekleyenler bildirilmez. Pencere odaktayken ve
// bekleyenler ekrandayken (Toplantı sayfası) gösterilmez.
// Yalnız masaüstü uygulamasında çalışır; telefona Web Push koordinatörden gider (team/pending-notice.ts).
import { useEffect } from "react";
import { meaningfulSummary } from "@workspace/shared";
import { liveSubscriber, type MeetingEvent } from "@/lib/live-stream";
import { meetingTexts } from "@/lib/strings";
import { readLastProject } from "@/lib/last-project";

interface NotificationBridge {
  bildir?: (d: { baslik: string; proje: string | null }) => void;
}

type Item = MeetingEvent["items"][number];

/** Bildirimde özetin en çok uzunluğu (Electron başlığı 120 karakterde kesilir; ad ve önek de sığsın). */
const SUMMARY_MAX = 90;
/** Aynı bildirim metni bu süre içinde yeniden gösterilmez. */
export const REPEAT_MS = 10 * 60_000;

/**
 * Yeni bekleyenler (saf): `gorulen` yerinde güncellenir (kalkan bekleyen unutulur). `ilk` olayda
 * bekleyenler yalnız görülür, bildirilmez.
 */
export function newPending(
  event: MeetingEvent | null,
  seen: Set<string>,
  first: boolean,
): MeetingEvent["items"] {
  const now = new Set((event?.items ?? []).map((o) => o.key));
  for (const a of [...seen]) if (!now.has(a)) seen.delete(a);
  const newValue = (event?.items ?? []).filter((o) => !seen.has(o.key));
  for (const o of newValue) seen.add(o.key);
  return first ? [] : newValue;
}

/** Bekleyenin bildirim metni (saf): ne beklendiği türe göre, temiz özetle. */
export function notificationText(o: Pick<Item, "from" | "summary" | "kind">): string {
  const summary = meaningfulSummary(o.summary, SUMMARY_MAX);
  const m = meetingTexts.notification;
  if (o.kind === "izin" || o.kind === "koordinator-izin")
    // "Komut: npm install" → "npm install"; diğer başlıklar ayraçla ("Dosya düzenleme · a.ts").
    return m.izin(
      o.from,
      summary?.replace(/^(?:Komut|Command):\s*/, "").replace(/: /, " · ") ?? null,
    );
  if (o.kind === "onay-karti") return m.onay(o.from, summary);
  return m.soru(o.from, summary);
}

/**
 * Yinelenen metni ayıklar (saf): `son` metin → son gösterilme anı, yerinde güncellenir; süresi
 * geçen kayıt unutulur. Aynı turda aynı metin bir kez kalır.
 */
export function filterRepeat(texts: string[], last: Map<string, number>, now: number): string[] {
  for (const [m, t] of last) if (now - t >= REPEAT_MS) last.delete(m);
  const out: string[] = [];
  for (const m of texts) {
    if (last.has(m)) continue;
    last.set(m, now);
    out.push(m);
  }
  return out;
}

export function AnswerNotification() {
  useEffect(() => {
    const bridge = (window as { workspaceMasaustu?: NotificationBridge }).workspaceMasaustu;
    if (!bridge?.bildir) return;
    const seen = new Set<string>();
    const last = new Map<string, number>();
    let first = true;
    return liveSubscriber("toplanti", (data) => {
      let event: MeetingEvent | null = null;
      try {
        event = JSON.parse(data) as MeetingEvent;
      } catch {
        return;
      }
      const newValue = newPending(event, seen, first);
      first = false;
      if (!newValue.length || (document.hasFocus() && location.pathname === "/toplanti")) return;
      const project = new Map(newValue.map((o) => [notificationText(o), o.project]));
      for (const title of filterRepeat([...project.keys()], last, Date.now()))
        bridge.bildir?.({ baslik: title, proje: project.get(title) ?? readLastProject() });
    });
  }, []);
  return null;
}
