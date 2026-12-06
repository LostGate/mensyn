// Anlık bildirim (Web Push, PLAN Aşama 3). Sohbete düşen her bildirim (onay, soru, engel, teslim,
// toplantı, kullanım uyarısı) abone cihazlara da gönderilir. Sessiz saatlerde gönderilmez (mesaj
// sohbette kalır). Uygulama açık ve öndeyse servis çalışanı bildirimi göstermez.
// VAPID anahtarları veri klasöründe (`push-anahtar.json`, depo dışı) durur; ilk açılışta üretilir.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import { and, asc, eq, gt } from "drizzle-orm";
import webpush from "web-push";
import { chatMessages, pushSubscriptions, type Db, readSetting, writeSetting } from "@workspace/db";
import type { ChatAction, NotificationKind } from "@workspace/shared";
import { SHUTDOWN_NOTIFICATION } from "./team/shutdown-command";
import { PUSH_CURSOR_KEY } from "@workspace/shared";

const CURSOR_KEY = PUSH_CURSOR_KEY;
export const PUSH_KEY_FILE = "push-anahtar.json";

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

export function pushKeyPath(dbPath: string): string {
  return dataPlaceResolve(dirname(dbPath), PUSH_KEY_FILE);
}

/** Anahtarları okur; yoksa üretip yazar. */
export function ensureVapidKeys(dbPath: string): VapidKeys {
  const path = pushKeyPath(dbPath);
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as VapidKeys;
  const keys = webpush.generateVAPIDKeys();
  writeFileSync(path, JSON.stringify(keys), { encoding: "utf8", mode: 0o600 });
  return keys;
}

/** "HH:MM-HH:MM" (gece yarısını aşabilir) aralığında mı? İstanbul saati. */
export function inQuietHours(range: string, now = new Date()): boolean {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(range);
  if (!m) return false;
  const [, h1, m1, h2, m2] = m.map(Number) as number[];
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const cur = get("hour") * 60 + get("minute");
  const start = h1! * 60 + m1!;
  const end = h2! * 60 + m2!;
  return start <= end ? cur >= start && cur < end : cur >= start || cur < end;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Günlük özet bildiriminin ilk satırı (başlık). */
export const LOG_SUMMARY_NOTIFICATION = "Günlük özet";
/** Bildirime dokununca açılan sekme (web lib/sayfa-adresleri.ts toplantiAdresi({ sekme: "ozet" })). */
export const LOG_SUMMARY_ADDRESS = "/toplanti?sekme=ozet";

/** Sohbet bildiriminden kısa bildirim metni ve açılacak adres. */
export function payloadFor(content: string, actions: ChatAction[], id: number): PushPayload {
  const lines = content.split("\n").filter((l) => l.trim());
  const first = lines[0] ?? "Mensyn";
  // Dış uygulama bildirimi (gelen kutusu): ilk satır başlık, gövdenin tamamı (ör. TikTok açıklaması telefonda
  // okunup kopyalansın). Web Push yükü ~4 KB.
  if (actions.some((a) => a.kind === "dis")) {
    return {
      title: first,
      body: lines.slice(1).join("\n").slice(0, 2400),
      url: "/",
      tag: `ws-${id}`,
    };
  }
  // Toplantı sayfası bekleyeni (team/pending-notice.ts): "Sizi bekliyor: <Ad>" + özet; sayfa açılır.
  // eski kayıtlar/oturumlar Türkçe işaret gönderebilir
  if (content.startsWith("Waiting for you:") || content.startsWith("Sizi bekliyor:")) {
    return {
      title: first,
      body: (lines[1] ?? "").replace(/[*_`#]/g, "").slice(0, 180),
      url: "/toplanti",
      tag: `ws-${id}`,
    };
  }
  // Günlük özet kartı (gunluk-ozet.ts): "Günlük özet" + tek satır; Toplantı > Günlük özet sekmesi açılır.
  if (content.startsWith(LOG_SUMMARY_NOTIFICATION)) {
    return {
      title: LOG_SUMMARY_NOTIFICATION,
      body: (lines[1] ?? "").slice(0, 180),
      url: LOG_SUMMARY_ADDRESS,
      tag: `ws-${id}`,
    };
  }
  // eski kayıtlar Türkçe başlıkla gelebilir
  if (content.startsWith(SHUTDOWN_NOTIFICATION) || content.startsWith("Kapanış hazırlığı")) {
    return { title: first, body: (lines[1] ?? "").slice(0, 180), url: "/", tag: "ws-kapanis" };
  }
  const meeting = actions.find((a) => a.kind === "toplanti");
  const title = meeting ? first.replace(/:$/, "") : "Mensyn";
  const body = (meeting ? (lines[1] ?? "") : first).replace(/[*_`#]/g, "").slice(0, 180);
  const approval = actions.find((a) => a.kind === "onay");
  const url = approval && approval.kind === "onay" ? `/onay/${approval.approvalId}` : "/";
  return { title, body, url, tag: `ws-${id}` };
}

/** Sohbet bildiriminin türü (Direktör bazı türleri telefona kapatabilir). */
export function notificationKind(content: string, actions: ChatAction[]): NotificationKind | null {
  if (actions.some((a) => a.kind === "toplanti")) return "toplanti";
  if (
    actions.some((a) => a.kind === "soru") ||
    content.startsWith("Waiting for you:") ||
    content.startsWith("Sizi bekliyor:")
  )
    return "soru";
  if (/^(Otomatik teslim|Teslim|Auto-delivered|Delivery)/.test(content)) return "teslim";
  if (actions.some((a) => a.kind === "onay")) return "onay";
  if (/^(Görev engellendi|Task blocked)/.test(content)) return "engel";
  if (/^(Claude kullanımı|Claude usage)/.test(content)) return "kullanim";
  if (content.startsWith(LOG_SUMMARY_NOTIFICATION)) return "ozet";
  if (/^(Abonelik yenileniyor|Hatırlatma|Subscription renewing|Reminder)/.test(content))
    return "hatirlatma";
  if (
    / — (\d+\/\d+ (adım bitti|steps done)|düzeltme bitti|fix done|geri bildirim uygulanamadı|feedback not applied)/.test(
      content,
    )
  ) {
    return "ilerleme";
  }
  return null;
}

export type PushSender = (
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<unknown>;

/**
 * Yeni sohbet bildirimlerini abonelere gönderir. İlk çalıştırmada imleç yalnızca şimdiye ayarlanır
 * (eski bildirimler gönderilmez). Sessiz saatlerde imleç ilerler ama gönderilmez.
 */
export async function pushNewNotifications(
  db: Db,
  opts: {
    keys: VapidKeys;
    quietHours: string;
    /** Telefona gönderilmeyen türler (sohbette yine görünür). */
    muted?: readonly NotificationKind[];
    now?: Date;
    send?: PushSender;
  },
): Promise<number> {
  const cursorRow = readSetting(db, CURSOR_KEY);
  const setCursor = (id: number) => writeSetting(db, CURSOR_KEY, String(id));
  const lastId =
    db.select({ id: chatMessages.id }).from(chatMessages).orderBy(asc(chatMessages.id)).all().at(-1)
      ?.id ?? 0;
  if (!cursorRow) {
    setCursor(lastId);
    return 0;
  }
  const rows = db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.role, "bildirim"), gt(chatMessages.id, Number(cursorRow))))
    .orderBy(asc(chatMessages.id))
    .all();
  if (rows.length === 0) return 0;
  setCursor(rows.at(-1)!.id);
  // Sessiz saatte yalnızca Direktör'ün bizzat kurduğu hatırlatmalar gider (o saati kendisi seçti).
  const quiet = inQuietHours(opts.quietHours, opts.now);

  const subs = db.select().from(pushSubscriptions).all();
  if (subs.length === 0) return 0;
  webpush.setVapidDetails("mailto:workspace@localhost", opts.keys.publicKey, opts.keys.privateKey);
  const send: PushSender =
    opts.send ?? ((sub, data) => webpush.sendNotification(sub, data, { TTL: 3600 }));
  let sent = 0;
  for (const row of rows) {
    const kind = notificationKind(row.content, row.actions);
    if (kind && opts.muted?.includes(kind)) continue;
    // Kapanış hazırlığını kullanıcı o an kendisi başlattı: sessiz saatte de gider.
    if (
      quiet &&
      !/^(Hatırlatma|Reminder):/.test(row.content) &&
      !row.content.startsWith(SHUTDOWN_NOTIFICATION) &&
      !row.content.startsWith("Kapanış hazırlığı") // eski kayıtlar Türkçe başlıkla gelebilir
    )
      continue;
    const data = JSON.stringify(payloadFor(row.content, row.actions, row.id));
    for (const s of subs) {
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data);
        sent++;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          // Abonelik artık geçersiz (cihaz izni kaldırdı / uygulama silindi).
          db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, s.endpoint)).run();
        } else {
          db.update(pushSubscriptions)
            .set({ lastError: String(error).slice(0, 200) })
            .where(eq(pushSubscriptions.endpoint, s.endpoint))
            .run();
        }
      }
    }
  }
  return sent;
}
