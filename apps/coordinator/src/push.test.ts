import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, openDatabase, pushSubscriptions, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import {
  ensureVapidKeys,
  inQuietHours,
  payloadFor,
  pushNewNotifications,
  type PushSender,
} from "./push";

describe("anlık bildirim", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  const sent: { endpoint: string; data: unknown }[] = [];
  const ok: PushSender = async (sub, data) => {
    sent.push({ endpoint: sub.endpoint, data: JSON.parse(data) });
  };
  // Gündüz (İstanbul 12:00) ve gece (03:00).
  const noon = new Date("2026-09-28T09:00:00Z");
  const night = new Date("2026-09-28T00:00:00Z");

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-push-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    sent.length = 0;
    db.insert(pushSubscriptions)
      .values({
        endpoint: "https://push.example/1",
        p256dh: "p",
        auth: "a",
        label: "iPhone · Safari",
      })
      .run();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const note = (content: string, actions: unknown[] = []) =>
    db
      .insert(chatMessages)
      .values({ role: "bildirim", status: "tamam", content, actions: actions as never })
      .run();

  it("sessiz saat aralığı gece yarısını aşabilir", () => {
    expect(inQuietHours("00:00-08:00", night)).toBe(true);
    expect(inQuietHours("00:00-08:00", noon)).toBe(false);
    expect(inQuietHours("23:00-07:00", new Date("2026-09-27T21:30:00Z"))).toBe(true);
  });

  it("anahtarlar bir kez üretilir, sonra aynısı okunur", () => {
    const a = ensureVapidKeys(join(dir, "t.db"));
    expect(ensureVapidKeys(join(dir, "t.db"))).toEqual(a);
  });

  it("ilk çalıştırmada eski bildirimler gönderilmez; sonrakiler gönderilir", async () => {
    const keys = ensureVapidKeys(join(dir, "t.db"));
    note("Eski bildirim");
    expect(
      await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send: ok }),
    ).toBe(0);
    note("Teslim bekliyor: Braket", [{ tur: "onay", approvalId: "ap-1" }]);
    expect(
      await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send: ok }),
    ).toBe(1);
    expect(sent[0]!.data).toMatchObject({
      title: "Mensyn",
      body: "Teslim bekliyor: Braket",
      url: "/onay/ap-1",
    });
    // Aynı bildirim ikinci kez gönderilmez.
    expect(
      await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send: ok }),
    ).toBe(0);
  });

  it("sessiz saatte gönderilmez ve sonra da gönderilmez (sohbette kalır)", async () => {
    const keys = ensureVapidKeys(join(dir, "t.db"));
    await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send: ok });
    note("Gece bildirimi");
    expect(
      await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: night, send: ok }),
    ).toBe(0);
    expect(
      await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send: ok }),
    ).toBe(0);
  });

  it("geçersiz abonelik (410) silinir", async () => {
    const keys = ensureVapidKeys(join(dir, "t.db"));
    await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send: ok });
    note("Bildirim");
    const gone: PushSender = async () => {
      throw Object.assign(new Error("Gone"), { statusCode: 410 });
    };
    await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send: gone });
    expect(db.select().from(pushSubscriptions).all()).toHaveLength(0);
  });

  it("toplantı bildirimi başlıkla gider", () => {
    const p = payloadFor(
      "Günlük durum:\nBugün 2 iş bitti.\n**Süren:** …",
      [{ kind: "toplanti", meetingId: "m" }],
      7,
    );
    expect(p).toMatchObject({
      title: "Günlük durum",
      body: "Bugün 2 iş bitti.",
      url: "/",
      tag: "ws-7",
    });
  });

  it("dış uygulama bildirimi (gelen kutusu): başlık ilk satır, gövdenin tamamı; adres ana sayfa", () => {
    const description = `What if motors vanished?

Follow for more.

#whatif #engineering ${"x".repeat(1500)}`;
    const p = payloadFor(
      `Video Studio — TikTok taslağı hazır: What if motors vanished?
Açıklama (kopyala-yapıştır), AI etiketini aç:

${description}`,
      [{ kind: "dis", source: "Video Studio" }],
      9,
    );
    expect(p.title).toBe("Video Studio — TikTok taslağı hazır: What if motors vanished?");
    expect(p.url).toBe("/");
    expect(p.body).toContain("#whatif #engineering");
    expect(p.body.length).toBeGreaterThan(180);
    expect(Buffer.byteLength(JSON.stringify(p))).toBeLessThan(4000);
  });
});
