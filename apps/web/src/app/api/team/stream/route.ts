// Ekip etkinliği canlı akışı (Server-Sent Events): koordinatörün yazdığı "ekip.durum" kaydı 100 ms'de
// bir okunur, değiştiyse "etkinlik" olayıyla gönderilir. Ofis sahnesi ve ekip kartları durum
// değişimini ~0,3 sn içinde görür (terminal sunucusu 0,1 + koordinatör 0,1 + bu akış 0,1 sn).
import { getTeamActivity } from "@workspace/db";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CHECK_MS = 100;
const PING_MS = 15_000;

export function GET(request: Request) {
  const encoder = new TextEncoder();
  let check: ReturnType<typeof setInterval> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (check) clearInterval(check);
    if (ping) clearInterval(ping);
  };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let last = "";
      const write = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      const tick = () => {
        try {
          const json = JSON.stringify(getTeamActivity(getDb()));
          if (json !== last) {
            last = json;
            write(`event: etkinlik\ndata: ${json}\n\n`);
          }
        } catch {
          // veritabanı anlık kilitliyse bir sonraki kontrolde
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
