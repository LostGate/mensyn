// Kabuğun canlı sayıları (SSE): her sayfa tek bağlantıyla abone olur (lib/canli-akis.ts).
//  - "onay": bekleyen onay kartı sayısı; kart açılır/kapanır açılmaz.
//  - "kullanim": plan kullanımı (oturum/hafta %); koordinatör yeni anlık görüntü yazınca.
//  - "sonuc": en son sonuç kartı (kimlik, başlık, proje); Electron'da masaüstü bildirimi için.
//  - "okunmamis": okunmamışı olan proje sohbetleri ve göstergenin türü (kenar çubuğu, telefon çipleri).
//  - "toplanti": kullanıcıyı bekleyenler (Toplantı rozeti ve masaüstü bildirimi; lib/toplanti-veri.ts).
//  - "yapilacak": Yapılacaklar panosunun imzası; koordinatör `yapilacak` ile kart ekleyince pano tazelenir.
//  - "sistem" (yalnız ?sistem=1): sunucu makinesinin CPU/GPU kullanımı ve sıcaklığı, 2 sn'de bir;
//    bağlanınca son 60 sn "sistem-gecmis" olarak gelir. Başlık göstergesi görünürken istemci bu
//    parametreyle bağlanır, pencere gizlenince parametresiz yeniden bağlanır: örnekleyici yalnız
//    dinleyici varken çalışır (lib/sistem-olcer.ts). Ayrı SSE açılmaz: tarayıcının sunucu başına
//    6 bağlantı sınırı zaten uzun ömürlü akışlarla dolu.
// Saniyede bir yalnız ucuz imzalar okunur; değişmeyen olay gönderilmez.
import { unreadMap, unreadSignature, lastResultItem, todoSignature } from "@workspace/db";
import { USAGE_SNAPSHOT_KEY } from "@workspace/shared";
import type { UsageEvent, UnreadEvent, ResultEvent, MeetingEvent } from "@/lib/live-stream";
import { getDb } from "@/lib/db";
import { pendingApproval, approvalSignature } from "@/lib/approvals";
import { teamPending } from "@/lib/team-pending";
import { pendingSummary } from "@/lib/meeting-data";
import { getUsageView, usageSetting } from "@/lib/usage";
import { rename, systemMeter } from "@/lib/system-meter";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CHECK_MS = 1000;
const PING_MS = 15_000;

function lastResult(): ResultEvent | undefined {
  try {
    return lastResultItem(getDb());
  } catch {
    return undefined;
  }
}

function readUnreadSignature(): string | null {
  try {
    return unreadSignature(getDb());
  } catch {
    return null;
  }
}

function readTodoSignature(): string | null {
  try {
    return todoSignature(getDb());
  } catch {
    // tablo henüz yok (migrasyon bekliyor) ya da veritabanı anlık kilitli
    return null;
  }
}

function usageSignature(): string {
  try {
    return usageSetting(USAGE_SNAPSHOT_KEY) ?? "";
  } catch {
    return "";
  }
}

export function GET(request: Request) {
  const encoder = new TextEncoder();
  let check: ReturnType<typeof setInterval> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  let releaseSystem: (() => void) | undefined;
  const system = new URL(request.url).searchParams.get("sistem") === "1";
  const stop = () => {
    if (check) clearInterval(check);
    if (ping) clearInterval(ping);
    releaseSystem?.();
    releaseSystem = undefined;
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let lastApproval: string | null = null;
      let lastUsage: string | null = null;
      let lastResultId: string | null | undefined;
      let lastUnread: string | null = null;
      let lastMeeting: string | null = null;
      let lastTodo: string | null = null;
      const write = (text: string) => {
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          stop();
        }
      };
      const tick = () => {
        const result = lastResult();
        if (result !== undefined && (result?.id ?? null) !== lastResultId) {
          lastResultId = result?.id ?? null;
          write(`event: sonuc\ndata: ${JSON.stringify(result)}\n\n`);
        }
        const approval = approvalSignature();
        if (approval !== lastApproval) {
          lastApproval = approval;
          write(`event: onay\ndata: ${pendingApproval()}\n\n`);
        }
        const unread = readUnreadSignature();
        if (unread !== null && unread !== lastUnread) {
          try {
            const data: UnreadEvent = unreadMap(getDb());
            lastUnread = unread;
            write(`event: okunmamis
data: ${JSON.stringify(data)}

`);
          } catch {
            // veritabanı anlık kilitliyse bir sonraki kontrolde denenir
          }
        }
        const meeting = pendingSummary();
        if (meeting.imza !== lastMeeting) {
          lastMeeting = meeting.imza;
          const data: MeetingEvent = {
            count: meeting.sayi,
            items: meeting.liste.map((b) => ({
              key: b.anahtar,
              summary: b.summary,
              from: b.sender.name,
              project: b.project,
              kind: b.kind,
            })),
            team: teamPending(meeting.liste),
          };
          write(`event: toplanti
data: ${JSON.stringify(data)}

`);
        }
        const todo = readTodoSignature();
        if (todo !== null && todo !== lastTodo) {
          lastTodo = todo;
          write(`event: yapilacak
data: ${JSON.stringify(todo)}

`);
        }
        const usage = usageSignature();
        if (usage !== lastUsage) {
          lastUsage = usage;
          try {
            const v = getUsageView();
            const data: UsageEvent = { session: v.session.percent, week: v.week.percent };
            write(`event: kullanim\ndata: ${JSON.stringify(data)}\n\n`);
          } catch {
            // veritabanı anlık kilitliyse bir sonraki kontrolde denenir
            lastUsage = null;
          }
        }
      };
      write("retry: 3000\n\n");
      tick();
      if (system) {
        const meter = systemMeter();
        const history = meter.history();
        if (history.length)
          write(`event: sistem-gecmis\ndata: ${JSON.stringify(history.map(rename))}\n\n`);
        releaseSystem = meter.subscribe((o) =>
          write(`event: sistem\ndata: ${JSON.stringify(rename(o))}\n\n`),
        );
      }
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
