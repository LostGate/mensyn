// Kullanım göstergesi: görünüm türetme, yoklama/geri çekilme, pencere başına tek eşik bildirimi.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { usagePeak, usageView, type UsageSnapshot } from "@workspace/shared";
import { currentUsagePeak, readSnapshot, refreshUsageIfDue, usageRefreshSoon } from "./usage";

const T0 = Date.parse("2026-09-27T10:00:00Z");
const snap = (session: number, week: number, fetchedAt = T0): UsageSnapshot => ({
  fetchedAt: new Date(fetchedAt).toISOString(),
  subscription: "max",
  session: { utilization: session, resetsAt: "2026-09-27T13:00:00Z" },
  week: { utilization: week, resetsAt: "2026-10-03T14:00:00Z" },
});

describe("kullanım görünümü", () => {
  it("taze veri kesin, 10–60 dk son bilinen, daha eskisi bilinmiyor", () => {
    expect(usageView(snap(36, 10), T0 + 60_000).session).toMatchObject({
      percent: 36,
      state: "kesin",
    });
    expect(usageView(snap(36, 10), T0 + 30 * 60_000).week.state).toBe("son_bilinen");
    expect(usageView(snap(36, 10), T0 + 61 * 60_000).session).toMatchObject({
      percent: null,
      state: "bilinmiyor",
    });
    expect(usageView(null).session.state).toBe("bilinmiyor");
  });

  it("sıfırlanma zamanı geçmişse yüzde gösterilmez", () => {
    const s = snap(90, 10);
    s.session!.resetsAt = new Date(T0 + 60_000).toISOString();
    expect(usageView(s, T0 + 5 * 60_000).session.state).toBe("sifirlandi");
  });

  it("en yüksek pencere paralellik kancasına verilir", () => {
    expect(usagePeak(usageView(snap(36, 72), T0))).toBe(72);
    expect(usagePeak(usageView(null))).toBeNull();
  });
});

describe("kullanım yoklaması", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-usage-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("dakikada bir yoklar; görüntüyü saklar", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      return snap(36, 10);
    };
    expect(await refreshUsageIfDue(db, dir, fetcher, new Date(T0))).toBe("guncellendi");
    expect(await refreshUsageIfDue(db, dir, fetcher, new Date(T0 + 30_000))).toBe("atlandi");
    expect(await refreshUsageIfDue(db, dir, fetcher, new Date(T0 + 60_000))).toBe("guncellendi");
    expect(calls).toBe(2);
    expect(readSnapshot(db)?.session?.utilization).toBe(36);
    // Saat sabit: gerçek saate göre 5 saatlik pencere "geçmiş" görünüp test kırılmasın.
    expect(currentUsagePeak(db, T0 + 5 * 60_000)).toBe(36);
  });

  it("ajan turu bitince yoklama öne çekilir (son denemeden en az 30 sn sonra)", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      return snap(40, 12);
    };
    expect(usageRefreshSoon(db, new Date(T0))).toBe(false); // henüz yoklama yok
    await refreshUsageIfDue(db, dir, fetcher, new Date(T0));
    expect(usageRefreshSoon(db, new Date(T0 + 10_000))).toBe(true);
    expect(await refreshUsageIfDue(db, dir, fetcher, new Date(T0 + 20_000))).toBe("atlandi");
    expect(await refreshUsageIfDue(db, dir, fetcher, new Date(T0 + 30_000))).toBe("guncellendi");
    expect(calls).toBe(2);
  });

  it("hata geri çekilmesindeyken tur sonu yoklamayı öne çekmez", async () => {
    const failing = async (): Promise<UsageSnapshot | null> => {
      throw new Error("429");
    };
    await refreshUsageIfDue(db, dir, failing, new Date(T0));
    expect(usageRefreshSoon(db, new Date(T0 + 60_000))).toBe(false);
    expect(await refreshUsageIfDue(db, dir, failing, new Date(T0 + 90_000))).toBe("atlandi");
  });

  it("hatada üstel geri çekilir (en çok 30 dk)", async () => {
    const failing = async (): Promise<UsageSnapshot | null> => {
      throw new Error("429");
    };
    expect(await refreshUsageIfDue(db, dir, failing, new Date(T0))).toBe("hata");
    expect(await refreshUsageIfDue(db, dir, failing, new Date(T0 + 9 * 60_000))).toBe("atlandi");
    expect(await refreshUsageIfDue(db, dir, failing, new Date(T0 + 10 * 60_000))).toBe("hata");
    // 2. hata → 20 dk; 3. hata → 30 dk (üst sınır)
    expect(await refreshUsageIfDue(db, dir, failing, new Date(T0 + 30 * 60_000))).toBe("hata");
    expect(await refreshUsageIfDue(db, dir, failing, new Date(T0 + 59 * 60_000))).toBe("atlandi");
    expect(await refreshUsageIfDue(db, dir, failing, new Date(T0 + 60 * 60_000))).toBe("hata");
  });

  it("%80'i aşan pencere için sıfırlanana kadar tek bildirim", async () => {
    const high = async () => snap(85, 20, Date.now());
    await refreshUsageIfDue(db, dir, high, new Date(T0));
    await refreshUsageIfDue(db, dir, high, new Date(T0 + 5 * 60_000));
    const rows = db.select().from(chatMessages).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.content).toContain("5-hour session 85%");
    // Yeni pencere (farklı sıfırlanma zamanı) yeniden bildirir.
    const next = async () => ({
      ...snap(81, 20, Date.now()),
      session: { utilization: 81, resetsAt: "2026-09-27T18:00:00Z" },
    });
    await refreshUsageIfDue(db, dir, next, new Date(T0 + 10 * 60_000));
    expect(db.select().from(chatMessages).all()).toHaveLength(2);
  });
});
