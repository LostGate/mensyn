// Gündem komuta merkezinin canlı akışı (SSE): gelen kutusu, projeler, çizelge ya da plan değişince "veri" olayı.
// Ekip etkinliği ~0,1 sn'de bir yazılır; burada 400 ms'de bir okunur (izin istemi sayfaya ~0,5 sn'de düşer).
import { commandCenterData } from "@/lib/command-center-data";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CHECK_MS = 400;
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
      let running = false;
      const write = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      const tick = async () => {
        if (running) return;
        running = true;
        try {
          const json = JSON.stringify(commandCenterData());
          if (json !== last) {
            last = json;
            write(`event: veri\ndata: ${json}\n\n`);
          }
        } catch {
          // veritabanı anlık kilitliyse bir sonraki kontrolde
        } finally {
          running = false;
        }
      };
      write("retry: 2000\n\n");
      void tick();
      check = setInterval(() => void tick(), CHECK_MS);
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
