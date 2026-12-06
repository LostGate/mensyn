// Seçili işin canlı çıktısı (Server-Sent Events): `?log=<ad>` (nazik günlüğü) ya da `?role=&id=`
// (çalışanın arka plan komutu). İlk olay dosyanın son BAS_BAYT'ı ("bas"), sonra dosya büyüdükçe yalnız
// eklenen kısım ("ek"); dosya küçülürse baştan. Yalnız pencere açık ve iş seçiliyken bağlanır; bağlantı
// kapanınca yoklama durur. `?raw=1`: dosyanın tamamı düz metin (Aç düğmesi).
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { NextResponse } from "next/server";
import { outputFile, readSource } from "@/lib/background-server";
import { apiError } from "@/lib/strings-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** İlk gönderilen kuyruk (bayt). */
const HEAD_BYTE = 256 * 1024;
/** Tek yoklamada gönderilen en çok ek (bayt); fazlası sonraki yoklamaya kalır. */
const ATTACHMENT_BYTE = 512 * 1024;
const POLL_MS = 250;
const PING_MS = 15_000;
/** Ham görünümde gönderilen en çok bayt (sondan). */
const RAW_BYTE = 16 * 1024 * 1024;

function read(path: string, start: number, length: number): Buffer {
  const fd = openSync(path, "r");
  try {
    const b = Buffer.alloc(length);
    const n = readSync(fd, b, 0, length, start);
    return b.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

const size = (path: string): number => {
  try {
    return statSync(path).size;
  } catch {
    return -1;
  }
};

export function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const source = readSource(q);
  const path = source ? outputFile(source) : null;
  if (!source || !path) return NextResponse.json({ error: apiError.noOutput }, { status: 404 });

  if (q.get("raw") === "1") {
    const n = size(path);
    if (n < 0) return NextResponse.json({ error: "no file" }, { status: 404 });
    const start = Math.max(0, n - RAW_BYTE);
    return new Response(new Uint8Array(read(path, start, n - start)), {
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  const encoder = new TextEncoder();
  let poll: ReturnType<typeof setInterval> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    if (poll) clearInterval(poll);
    if (ping) clearInterval(ping);
  };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          stop();
        }
      };
      let location = -1;
      let decoder = new StringDecoder("utf8");
      const tick = () => {
        const n = size(path);
        if (n < 0) {
          if (location !== -2) write("yok", { path });
          location = -2;
          return;
        }
        if (location < 0 || n < location) {
          // ilk okuma ya da dosya küçüldü (yeniden yazıldı): son BAS_BAYT, satır başından
          decoder = new StringDecoder("utf8");
          const start = Math.max(0, n - HEAD_BYTE);
          let b = read(path, start, n - start);
          if (start > 0) {
            const nl = b.indexOf(0x0a);
            if (nl >= 0) b = b.subarray(nl + 1);
          }
          write("bas", { text: decoder.write(b), truncated: start > 0, size: n, path });
          location = n;
          return;
        }
        if (n > location) {
          const length = Math.min(ATTACHMENT_BYTE, n - location);
          const b = read(path, location, length);
          location += b.length;
          const text = decoder.write(b);
          if (text) write("ek", { text, size: location });
        }
      };
      controller.enqueue(encoder.encode("retry: 2000\n\n"));
      tick();
      poll = setInterval(tick, POLL_MS);
      ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          stop();
        }
      }, PING_MS);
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
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
