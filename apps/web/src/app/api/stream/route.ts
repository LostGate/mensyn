// Canlı akış (PLAN 9.1, M6): Server-Sent Events. Veritabanındaki değişiklik imzası saniyede bir
// kontrol edilir; değişince istemciye "degisim" olayı gider, istemci sayfayı tazeler.
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { approvalSignature } from "@/lib/approvals";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CHECK_MS = 1000;
const PING_MS = 15_000;

function signature(): string {
  const row = getDb().get<{ sig: string }>(sql`
    select
      (select coalesce(max(id), 0) from task_events) || '|' ||
      (select coalesce(max(updated_at), '') from tasks) || '|' ||
      (select count(*) from approvals where status = 'bekliyor') || ':' ||
      (select coalesce(max(coalesce(decided_at, created_at)), '') from approvals) || '|' ||
      (select count(*) from questions where status = 'bekliyor') || '|' ||
      (select coalesce(group_concat(role || status || coalesce(current_step, ''), ','), '') from role_status) || '|' ||
      (select count(*) from task_commands where status = 'bekliyor') || ':' ||
      (select coalesce(max(applied_at), '') from task_commands) || '|' ||
      (select count(*) from projects)
      as sig
  `);
  // Onay kartları ayrı sorgu: tablo migrasyondan önce yoksa ana imza bozulmasın.
  return `${row?.sig ?? ""}|${approvalSignature()}`;
}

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
          const sig = signature();
          if (sig !== last) {
            last = sig;
            write(`event: degisim\ndata: ${Date.now()}\n\n`);
          }
        } catch {
          // veritabanı anlık kilitliyse bir sonraki kontrolde denenir
        }
      };
      write("retry: 3000\n\n");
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
