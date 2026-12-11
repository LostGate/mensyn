import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, openDatabase, pushSubscriptions, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { parsePreferences, preferencesText } from "@workspace/shared";
import { chatToolHandlers } from "./chat/tools";
import { dueMeeting } from "./meetings";
import { preferenceNotesForTeam, readPreferences } from "./prefs";
import { ensureVapidKeys, notificationKind, pushNewNotifications } from "./push";

describe("Direktör tercihleri", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let h: ReturnType<typeof chatToolHandlers>;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-pref-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    h = chatToolHandlers({ db, projectId: null, addAction: () => {}, outputsDir: dir });
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("varsayılanlar; bozuk kayıt varsayılana düşer", () => {
    expect(parsePreferences(null)).toMatchObject({
      quietHours: "00:00-08:00",
      meetingTime: "09:00",
      weeklyDay: 1,
      style: "kisa",
    });
    expect(parsePreferences("{bozuk").style).toBe("kisa");
  });

  it("eski (Türkçe) alan adlı kayıt yeni adlarla okunur", () => {
    const p = parsePreferences(
      JSON.stringify({
        notlar: ["a"],
        sessiz_saatler: "01:00-02:00",
        toplanti_saati: "07:15",
        haftalik_gun: 3,
        gunluk_toplanti: false,
        uslup: "normal",
        mizah: 10,
        durustluk: 20,
        guven: 30,
        gunluk_ozet: false,
        gunluk_ozet_saati: "13:00",
        kapali_bildirimler: ["onay"],
      }),
    );
    expect(p).toEqual({
      notes: ["a"],
      quietHours: "01:00-02:00",
      meetingTime: "07:15",
      weeklyDay: 3,
      dailyMeeting: false,
      style: "normal",
      humor: 10,
      honesty: 20,
      trust: 30,
      dailySummary: false,
      dailySummaryTime: "13:00",
      mutedNotifications: ["onay"],
    });
  });

  it("sohbetten not eklenir/silinir, ayarlar değişir; geçersiz değer reddedilir", async () => {
    await h.tercihGuncelle({ not_ekle: "Commit mesajları İngilizce olsun" });
    await h.tercihGuncelle({ not_ekle: "Robot kolu önceliklidir" });
    await h.tercihGuncelle({ not_sil: "commit", toplanti_saati: "08:30", uslup: "normal" });
    const p = readPreferences(db);
    expect(p.notes).toEqual(["Robot kolu önceliklidir"]);
    expect(p).toMatchObject({ meetingTime: "08:30", style: "normal" });
    expect(preferenceNotesForTeam(db)).toContain("Robot kolu önceliklidir");
    expect(preferencesText(p)).toContain("günlük 08:30");
    expect((await h.tercihGuncelle({ sessiz_saatler: "25:00-07:00" })).isError).toBe(true);
    expect((await h.tercihGuncelle({ not_sil: "9" })).isError).toBe(true);
  });

  it("toplantı saati, haftalık gün ve günlük kapatma uygulanır", async () => {
    await h.tercihGuncelle({ toplanti_saati: "08:30", haftalik_gun: 5 });
    // Salı 08:20 / 08:40 İstanbul; cuma haftalık.
    expect(dueMeeting(db, new Date("2026-09-29T05:20:00Z"))).toBeNull();
    expect(dueMeeting(db, new Date("2026-09-29T05:40:00Z"))).toBe("gunluk");
    expect(dueMeeting(db, new Date("2026-10-02T05:40:00Z"))).toBe("haftalik");
    await h.tercihGuncelle({ gunluk_toplanti: false });
    expect(dueMeeting(db, new Date("2026-09-29T05:40:00Z"))).toBeNull();
    expect(dueMeeting(db, new Date("2026-10-02T05:40:00Z"))).toBe("haftalik");
  });

  it("telefona kapatılan bildirim türü gönderilmez", async () => {
    expect(notificationKind("Rapor — 2/5 adım bitti", [])).toBe("ilerleme");
    expect(notificationKind("Teslim bekliyor: X", [{ kind: "onay", approvalId: "a" }])).toBe(
      "teslim",
    );
    expect(notificationKind("Plan onayı bekliyor: X", [{ kind: "onay", approvalId: "a" }])).toBe(
      "onay",
    );
    const keys = ensureVapidKeys(join(dir, "t.db"));
    db.insert(pushSubscriptions).values({ endpoint: "https://p/1", p256dh: "p", auth: "a" }).run();
    const sent: string[] = [];
    const send = async (_s: unknown, d: string) => {
      sent.push(d);
    };
    const noon = new Date("2026-09-28T09:00:00Z");
    await pushNewNotifications(db, { keys, quietHours: "00:00-08:00", now: noon, send });
    for (const content of ["Rapor — 1/3 adım bitti", "Görev engellendi: X — derleme"]) {
      db.insert(chatMessages)
        .values({ role: "bildirim", status: "tamam", content, actions: [] })
        .run();
    }
    await pushNewNotifications(db, {
      keys,
      quietHours: "00:00-08:00",
      muted: ["ilerleme"],
      now: noon,
      send,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("engellendi");
  });
});
