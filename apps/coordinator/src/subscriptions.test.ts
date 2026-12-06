import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, openDatabase, subscriptions, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { addPeriod, monthlyTotals, nextRenewal } from "@workspace/shared";
import { chatToolHandlers } from "./chat/tools";
import { renewalReminders, upcomingRenewals } from "./subscriptions";

describe("abonelik hesapları", () => {
  it("dönem ekleme ay sonunu korur", () => {
    expect(addPeriod("2026-01-31", "aylik")).toBe("2026-02-28");
    expect(addPeriod("2028-01-31", "aylik")).toBe("2028-02-29");
    expect(addPeriod("2026-12-15", "aylik")).toBe("2027-01-15");
    expect(addPeriod("2026-03-10", "yillik")).toBe("2027-03-10");
  });

  it("geçmiş yenileme bugüne ya da sonrasına taşınır", () => {
    expect(nextRenewal("2026-07-12", "aylik", "2026-09-27")).toBe("2026-10-12");
    expect(nextRenewal("2026-09-27", "aylik", "2026-09-27")).toBe("2026-09-27");
  });

  it("aylık toplam para birimine göre; yıllık 12'ye bölünür, pasif sayılmaz", () => {
    expect(
      monthlyTotals([
        { fee: 100, currency: "USD", period: "aylik", active: true },
        { fee: 120, currency: "USD", period: "yillik", active: true },
        { fee: 300, currency: "TRY", period: "aylik", active: true },
        { fee: 50, currency: "USD", period: "aylik", active: false },
      ]),
    ).toEqual({ USD: 110, TRY: 300 });
  });
});

describe("yenileme hatırlatması ve sohbet aracı", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-abone-"));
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

  // İstanbul 2026-10-09 12:00
  const now = new Date("2026-10-09T09:00:00Z");

  it("geçen tarih ileri alınır; 3 gün kala bir kez hatırlatılır", () => {
    db.insert(subscriptions)
      .values([
        {
          id: "a",
          name: "Claude Max 5x",
          monthlyFee: 100,
          currency: "USD",
          renewalDate: "2026-09-12",
        },
        { id: "b", name: "Uzak", monthlyFee: 5, currency: "USD", renewalDate: "2026-10-30" },
        {
          id: "c",
          name: "Pasif",
          monthlyFee: 5,
          currency: "USD",
          renewalDate: "2026-10-10",
          active: false,
        },
      ])
      .run();
    expect(renewalReminders(db, now)).toBe(1);
    expect(renewalReminders(db, now)).toBe(0);
    const a = db
      .select()
      .from(subscriptions)
      .all()
      .find((s) => s.id === "a")!;
    expect(a.renewalDate).toBe("2026-10-12");
    expect(db.select().from(chatMessages).all()[0]!.content).toContain("Claude Max 5x");
    expect(upcomingRenewals(db, now).map((r) => r.name)).toEqual(["Claude Max 5x"]);
  });

  it("sohbetten eklenir, aynı adla güncellenir, pasif yapılır; liste toplamı verir", async () => {
    const h = chatToolHandlers({ db, projectId: null, addAction: () => {}, outputsDir: dir });
    await h.abonelikKaydet({
      ad: "Claude Max 5x",
      fee: 100,
      para_birimi: "usd",
      donem: "aylik",
      refresh: "2026-10-12",
      not: "",
      aktif: true,
    });
    await h.abonelikKaydet({
      ad: "claude max 5X",
      fee: 200,
      para_birimi: "USD",
      donem: "aylik",
      refresh: null,
      not: "",
      aktif: true,
    });
    expect(db.select().from(subscriptions).all()).toHaveLength(1);
    expect(db.select().from(subscriptions).get()!.monthlyFee).toBe(200);
    const list = await h.abonelikListele();
    expect(list.content[0]!.text).toContain("Monthly total: 200 USD");
    expect(
      (
        await h.abonelikKaydet({
          ad: "X",
          fee: 1,
          para_birimi: "dolar",
          donem: "aylik",
          refresh: null,
          not: "",
          aktif: true,
        })
      ).isError,
    ).toBe(true);
  });
});
