// "Başlat" uçtan uca: kart → kuyruk kaydı (kuyruk ekle ile aynı) → bütçe izi; sınır dolunca eklenmez.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  LOG_SUMMARY_BUDGET_KEY,
  USAGE_SNAPSHOT_KEY,
  type LogSummaryRecord,
} from "@workspace/shared";
import { openDatabase, type Db } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import {
  budgetRead,
  budgetRefresh,
  logSummaryFind,
  logSummarySave,
  logSummaries,
  suggestionStart,
  lastLogSummary,
} from "./gunluk-ozet";
import { listQueue } from "./queue";
import { queueItems, settings } from "./schema";
import { listChatItems } from "./sohbet";

let db: Db;
let close: () => void;
const now = new Date("2026-11-16T12:00:00+03:00");
const CARD = "gunluk-ozet-2026-11-16";

beforeEach(() => {
  const o = openDatabase({ path: ":memory:", migrationsFolder: defaultMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => close());

function setting(key: string, value: unknown) {
  const v = JSON.stringify(value);
  db.insert(settings)
    .values({ key, value: v })
    .onConflictDoUpdate({ target: settings.key, set: { value: v } })
    .run();
}

function usage(week: number) {
  setting(USAGE_SNAPSHOT_KEY, {
    fetchedAt: now.toISOString(),
    subscription: "max",
    session: { utilization: 5, resetsAt: "2026-11-16T14:00:00Z" },
    week: { utilization: week, resetsAt: "2026-11-21T14:00:00Z" },
  });
}

function card(id = CARD, old = false): LogSummaryRecord {
  return {
    id,
    time: now.toISOString(),
    kind: "gunluk_ozet",
    text: "2 öneri",
    summary: {
      date: "2026-11-16",
      finished: [],
      pending: [],
      budget: { used: 0, limit: 20, full: false },
      ...(old ? { stale: true } : {}),
      suggestions: [
        {
          id: "o1",
          project: "robot-projesi",
          projectName: "Sample Robotics",
          title: "Servo notunu yaz",
          benefit: "Kart gelince kurulum hızlanır",
          magnitude: "kucuk",
          task: "[Günlük özet önerisi · Sample Robotics] Servo notunu yaz.",
          status: "bekliyor",
        },
        {
          id: "o2",
          project: "workspace",
          projectName: "Workspace",
          title: "İkinci iş",
          benefit: "Fayda",
          magnitude: "orta",
          task: "İkinci iş tarifi",
          status: "bekliyor",
        },
      ],
    },
  };
}

describe("eski kart kaydı", () => {
  it("eski alan adlı kartlar yeni adlarla okunur", () => {
    const old = [
      {
        id: CARD,
        zaman: "2026-11-16T09:00:00Z",
        tur: "gunluk_ozet",
        metin: "m",
        ozet: {
          tarih: "2026-11-15",
          bitenler: ["a"],
          bekleyenler: [{ metin: "p", kaynak: "k", kimlik: "onay:1" }],
          oneriler: [
            {
              id: "o1",
              proje: "x",
              projeAdi: "X",
              baslik: "b",
              fayda: "f",
              buyukluk: "orta",
              gorev: "g",
              durum: "bekliyor",
            },
          ],
          butce: { kullanilan: 1, sinir: 20, dolu: false },
          odak: "x",
          eski: true,
        },
      },
    ];
    db.insert(settings)
      .values({ key: "gunluk_ozet_kartlar", value: JSON.stringify(old) })
      .run();
    const [card] = logSummaries(db);
    expect(card).toMatchObject({
      id: CARD,
      time: "2026-11-16T09:00:00Z",
      kind: "gunluk_ozet",
      text: "m",
      summary: {
        date: "2026-11-15",
        finished: ["a"],
        pending: [{ text: "p", source: "k", identity: "onay:1" }],
        suggestions: [
          {
            project: "x",
            projectName: "X",
            title: "b",
            benefit: "f",
            magnitude: "orta",
            task: "g",
            status: "bekliyor",
          },
        ],
        budget: { used: 1, limit: 20, full: false },
        focus: "x",
        stale: true,
      },
    });
  });
});

describe("oneriBaslat", () => {
  it("öneriyi projesiyle kuyruğa ekler, kartı ve bütçe izini günceller", () => {
    usage(30);
    logSummarySave(db, card());
    expect(suggestionStart(db, CARD, "o1", now).ok).toBe(true);
    const q = listQueue(db);
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({
      text: "[Günlük özet önerisi · Sample Robotics] Servo notunu yaz.",
      projectId: "robot-projesi",
      status: "bekliyor",
    });
    const item = logSummaryFind(db, CARD);
    expect(item?.kind === "gunluk_ozet" && item.summary.suggestions[0]).toMatchObject({
      status: "baslatildi",
      queueNo: q[0]!.no,
    });
    expect(budgetRead(db).jobs).toEqual([
      { queueId: q[0]!.id, start: null, end: null, closed: false },
    ]);
    // aynı öneri ikinci kez eklenmez
    expect(suggestionStart(db, CARD, "o1", now).ok).toBe(false);
    expect(listQueue(db)).toHaveLength(1);
  });

  it("öneri işleri haftalık kotanın %20 payını doldurunca Başlat reddedilir", () => {
    usage(30);
    logSummarySave(db, card());
    expect(suggestionStart(db, CARD, "o1", now).ok).toBe(true);
    const id = listQueue(db)[0]!.id;
    // iş başlar (%30), sürerken haftalık kullanım %51'e çıkar, biter
    db.update(queueItems).set({ status: "suruyor" }).where(eq(queueItems.id, id)).run();
    budgetRefresh(db, now);
    usage(51);
    db.update(queueItems).set({ status: "bitti" }).where(eq(queueItems.id, id)).run();
    expect(budgetRefresh(db, now)).toEqual({ used: 21, limit: 20, full: true });

    const r = suggestionStart(db, CARD, "o2", now);
    expect(r).toMatchObject({ ok: false, hata: expect.stringMatching(/payı doldu/) });
    expect(listQueue(db)).toHaveLength(1);
    // kart dolu bütçeyle güncellenir (Başlat pasif görünür)
    expect(lastLogSummary(db)?.summary.budget.full).toBe(true);
  });

  it("yeni hafta gelince bütçe yeniden açılır", () => {
    setting(LOG_SUMMARY_BUDGET_KEY, {
      week: "2026-11-14T14:00:00Z",
      jobs: [{ queueId: "x", start: 0, end: 25, closed: true }],
    });
    usage(1);
    logSummarySave(db, card());
    expect(suggestionStart(db, CARD, "o2", now).ok).toBe(true);
  });

  it("eski kartta ve bilinmeyen kartta eklemez", () => {
    logSummarySave(db, card("gunluk-ozet-2026-11-15", true));
    expect(suggestionStart(db, "gunluk-ozet-2026-11-15", "o1", now).ok).toBe(false);
    expect(suggestionStart(db, "yok", "o1", now).ok).toBe(false);
    expect(listQueue(db)).toHaveLength(0);
  });
});

describe("günlük özet kaydı", () => {
  it("sohbete yazılmaz; aynı kimlik yerinde güncellenir, en yeni başta, sınırda kırpılır", () => {
    logSummarySave(db, card());
    logSummarySave(db, { ...card(), text: "güncel" });
    expect(logSummaries(db)).toHaveLength(1);
    expect(lastLogSummary(db)?.text).toBe("güncel");
    expect(listChatItems(db, 50, null)).toEqual([]);
    for (let g = 1; g <= 20; g++) {
      const t = `2026-10-${String(g).padStart(2, "0")}`;
      logSummarySave(db, { ...card(`gunluk-ozet-${t}`), time: `${t}T09:00:00.000Z` });
    }
    expect(logSummaries(db)).toHaveLength(14);
    expect(lastLogSummary(db)?.id).toBe(CARD);
  });
});
