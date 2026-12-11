// Telefondan paylaşım ("Jarvis'e gönder"): paylaşılan başlık/metin/bağlantı → koordinatör sohbetine
// giden mesaj. Mesaj, sohbet ws'si üzerinden (yerel köken) gönderilir; ekler önceden kaydedilir.
import WebSocket from "ws";
import type { ChatAttachment } from "@workspace/shared";
import { helperLibText } from "./strings-lib";

const URL_RE = /https?:\/\/[^\s<>"]+/i;

/** Paylaşım alanlarından tek mesaj; bağlantı metnin içinde de gelmişse iki kez yazılmaz. */
export function sharingText(g: {
  baslik?: string | null;
  metin?: string | null;
  url?: string | null;
}): string {
  const title = g.baslik?.trim() ?? "";
  let text = g.metin?.trim() ?? "";
  const url = g.url?.trim() || URL_RE.exec(text)?.[0] || "";
  if (url && text.includes(url)) text = text.replace(url, "").trim();
  const parts = [title && title !== text ? title : "", text, url].filter(Boolean);
  return parts.length ? helperLibText.sharedContent(parts.join("\n")) : helperLibText.shared;
}

/**
 * Başka bir sitenin (tarayıcıda açık herhangi bir sayfa) bu bilgisayara form gönderip koordinatöre mesaj
 * sokmasını önler: köken başlığı varsa isteğin kendi adresiyle aynı olmalı. PWA aynı kökenden, iOS
 * Kestirmeler köken başlığı olmadan gelir.
 */
export function originAllowed(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Koordinatör sohbetine gönderir (bağlanır, geçmiş gelince yollar, kapanır). */
export function sendToChat(
  text: string,
  additions: ChatAttachment[],
  webPort: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${webPort + 1}/sohbet`, {
      origin: `http://127.0.0.1:${webPort}`,
    });
    const time = setTimeout(() => {
      ws.terminate();
      reject(new Error(helperLibText.coordinatorUnreachable));
    }, 8000);
    ws.on("message", () => {
      ws.send(
        JSON.stringify({
          t: "gonder",
          text,
          ...(additions.length ? { attachments: additions } : {}),
        }),
        (err) => {
          clearTimeout(time);
          setTimeout(() => ws.close(), 200);
          if (err) reject(err);
          else resolve();
        },
      );
    });
    ws.on("error", (e) => {
      clearTimeout(time);
      reject(e);
    });
  });
}
