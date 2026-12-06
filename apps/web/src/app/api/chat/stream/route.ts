// Sohbet akışı (SSE): değişen mesajları (akan yanıt dahil) ve durumu değişen kartları gönderir.
// İstemci `since` ile son gördüğü güncelleme zamanını verir; bağlantı koparsa kaldığı yerden sürer.
import { cardSignature, chatChangesSince, latestChatUpdate, recentCardMessages } from "@/lib/chat";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CHECK_MS = 250;
const PING_MS = 15_000;

export function GET(request: Request) {
  const encoder = new TextEncoder();
  const since = new URL(request.url).searchParams.get("since");
  let check: ReturnType<typeof setInterval> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (check) clearInterval(check);
    if (ping) clearInterval(ping);
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let last = since ?? latestChatUpdate();
      let cards = cardSignature();
      const write = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      const send = (items: unknown[]) => {
        if (items.length) write(`event: mesajlar\ndata: ${JSON.stringify(items)}\n\n`);
      };
      const tick = () => {
        try {
          const changed = chatChangesSince(last);
          if (changed.length) {
            last = changed.reduce((m, c) => (c.updatedAt > m ? c.updatedAt : m), last);
            send(changed);
          }
          const sig = cardSignature();
          if (sig !== cards) {
            cards = sig;
            send(recentCardMessages());
          }
        } catch {
          // veritabanı anlık kilitliyse bir sonraki kontrolde denenir
        }
      };
      write("retry: 2000\n\n");
      tick();
      check = setInterval(tick, CHECK_MS);
      ping = setInterval(() => write(": ping\n\n"), PING_MS);
      request.signal.addEventListener("abort", () => {
        stop();
        try {
          controller.close();
        } catch {
          // zaten kapalı
        }
      });
    },
    cancel() {
      stop();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
