import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { LogSummary, FocusSignalSummary } from "@workspace/shared";
import { openDatabase, type Db } from "./client";
import {
  agendaFocus,
  agendaFocusSentence,
  agendaFocusFix,
  agendaFocusFree,
  topicLedger,
  topicPostpone,
  topicBackGet,
  topicClose,
  focusDbSignals,
  focusSignalSummaryWrite,
  summaryFilter,
} from "./gundem";
import { logSummarySave, suggestionStart, lastLogSummary } from "./gunluk-ozet";
import { defaultMigrationsFolder } from "./migrations";
import { approvalCards, queueItems, chatItems } from "./schema";

const NOW = new Date("2026-11-24T12:00:00Z");

describe("gündem deposu", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-gundem-"));
    const o = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = o.db;
    close = () => o.sqlite.close();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const SUMMARY: LogSummary = {
    date: "2026-11-24",
    finished: ["Sample Robotics: site yayına hazır"],
    pending: [
      { text: "Ana sayfa tasarımı", source: "Sample Robotics · onay kartı #1", identity: "onay:1" },
      { text: "Motor sürücü testini basıp denemeniz bekleniyor", source: "Sample Robotics" },
      { text: "Logo rengini seçmeniz bekleniyor", source: "Video Studio" },
    ],
    suggestions: [
      {
        id: "o1",
        project: "robot-projesi",
        projectName: "Sample Robotics",
        title: "Servo notunu yaz",
        benefit: "Kurulum hızlanır",
        magnitude: "kucuk",
        task: "Servo notunu yaz.",
        status: "bekliyor",
      },
      {
        id: "o2",
        project: "workspace",
        projectName: "Workspace",
        title: "Arşiv aramasını hızlandır",
        benefit: "Geçmiş anında açılır",
        magnitude: "orta",
        task: "Arşiv aramasını hızlandır.",
        status: "bekliyor",
      },
    ],
    budget: { used: 0, limit: 20, full: false },
  };

  const approvalOpen = (no: number, status = "bekliyor") =>
    db
      .insert(approvalCards)
      .values({
        no,
        title: "Ana sayfa tasarımı",
        summary: "x",
        project: "robot-projesi",
        status: status,
      } as never)
      .run();

  it("bitti → konu gider ve farklı cümleyle de geri gelmez; geri al → yeniden görünür", () => {
    approvalOpen(1);
    expect(summaryFilter(db, SUMMARY, NOW).pending).toHaveLength(3);

    const k = topicClose(
      db,
      {
        kind: "not",
        text: "Motor sürücü testini basıp denemeniz bekleniyor",
        source: "Sample Robotics",
      },
      NOW,
    );
    expect(summaryFilter(db, SUMMARY, NOW).pending.map((b) => b.text)).toEqual([
      "Ana sayfa tasarımı",
      "Logo rengini seçmeniz bekleniyor",
    ]);
    // Ertesi gün model aynı konuyu başka cümleyle yazsa da süzülür.
    const tomorrow: LogSummary = {
      ...SUMMARY,
      pending: [{ text: "Motor sürücüsü testini denemeniz gerekiyor", source: "Sample Robotics" }],
    };
    expect(summaryFilter(db, tomorrow, NOW).pending).toEqual([]);

    expect(topicBackGet(db, k.identity, NOW)).toBe(true);
    expect(topicBackGet(db, k.identity, NOW)).toBe(false);
    expect(summaryFilter(db, tomorrow, NOW).pending).toHaveLength(1);
  });

  it("ertelenen konu süre dolunca kendiliğinden geri gelir", () => {
    topicPostpone(
      db,
      { kind: "not", text: "Logo rengini seçmeniz bekleniyor", source: "Video Studio" },
      24,
      NOW,
    );
    expect(topicLedger(db, NOW)).toMatchObject([{ status: "ertelendi" }]);
    expect(summaryFilter(db, SUMMARY, NOW).pending.map((b) => b.text)).not.toContain(
      "Logo rengini seçmeniz bekleniyor",
    );
    const later = new Date(NOW.getTime() + 25 * 3600_000);
    expect(topicLedger(db, later)).toEqual([]);
    expect(summaryFilter(db, SUMMARY, later).pending.map((b) => b.text)).toContain(
      "Logo rengini seçmeniz bekleniyor",
    );
  });

  it("karara bağlanan onay kartı karttan kendiliğinden düşer", () => {
    approvalOpen(1, "onaylandi");
    expect(summaryFilter(db, SUMMARY, NOW).pending.map((b) => b.identity)).not.toContain("onay:1");
  });

  it('"bir daha önerme" öneriyi gizler; Başlat öneriyi deftere yazar (bitince yeniden önerilmez)', () => {
    topicClose(
      db,
      { kind: "oneri", text: "Workspace: Arşiv aramasını hızlandır", source: "Workspace" },
      NOW,
    );
    expect(summaryFilter(db, SUMMARY, NOW).suggestions.map((o) => o.id)).toEqual(["o1"]);

    logSummarySave(db, {
      id: "gunluk-ozet-2026-11-24",
      time: NOW.toISOString(),
      kind: "gunluk_ozet",
      text: "",
      summary: SUMMARY,
    });
    expect(suggestionStart(db, "gunluk-ozet-2026-11-24", "o1", NOW).ok).toBe(true);
    expect(topicLedger(db, NOW).map((k) => k.text)).toContain("Sample Robotics: Servo notunu yaz");
    // Başlatılan öneri bugünkü kartta kalır.
    expect(
      summaryFilter(db, lastLogSummary(db)!.summary, NOW).suggestions.map((o) => [o.id, o.status]),
    ).toEqual([["o1", "baslatildi"]]);
    // Yarın aynı iş yeniden önerilirse süzülür.
    const tomorrow: LogSummary = {
      ...SUMMARY,
      suggestions: [{ ...SUMMARY.suggestions[0]!, title: "Servo notunu yaz" }],
    };
    expect(summaryFilter(db, tomorrow, NOW).suggestions).toEqual([]);
  });

  describe("odak", () => {
    const SIGNAL: FocusSignalSummary = {
      time: NOW.toISOString(),
      candidates: [
        { project: "workspace", name: "Workspace", score: 6, topic: "bilgi merkezi" },
        { project: "robot-projesi", name: "Sample Robotics", score: 2, topic: "site" },
      ],
      projects: [
        { project: "robot-projesi", name: "Sample Robotics" },
        { project: "workspace", name: "Workspace" },
      ],
    };

    it("sinyal özeti yoksa odak belirsiz; içerik aynıysa yeniden yazılmaz", () => {
      expect(agendaFocus(db, NOW).project).toBeNull();
      expect(focusSignalSummaryWrite(db, SIGNAL)).toBe(true);
      expect(focusSignalSummaryWrite(db, { ...SIGNAL, time: "2026-11-24T12:01:00Z" })).toBe(false);
      expect(agendaFocusSentence(db, NOW)).toBe(
        "Şu an Workspace üzerinde çalışıyorsunuz: bilgi merkezi.",
      );
    });

    it("düzeltme anında geçerli olur ve kalıcıdır; serbest bırakınca öğrenilen kalır", () => {
      focusSignalSummaryWrite(db, SIGNAL);
      expect(agendaFocusFix(db, "bilinmeyen", NOW)).toBeNull();
      expect(agendaFocusFix(db, "robot-projesi", NOW)).toMatchObject({
        project: "robot-projesi",
        source: "duzeltme",
      });
      expect(agendaFocus(db, NOW).project).toBe("robot-projesi");
      // Sabit kalkınca sinyaller yeniden belirler (6×0,85 > 2×1,25).
      expect(agendaFocusFree(db, NOW).project).toBe("workspace");
      // İki düzeltme daha: öğrenilen ağırlık artık sabit olmadan da Sample Robotics'i öne alır mı? (6×0,55=3,3 > 2×1,75=3,5 değil)
      agendaFocusFix(db, "robot-projesi", NOW);
      agendaFocusFree(db, NOW);
      agendaFocusFix(db, "robot-projesi", NOW);
      expect(agendaFocusFree(db, NOW).project).toBe("robot-projesi");
    });

    it("veritabanı sinyalleri: Ali'nin proje mesajları, onay kartları, kuyruk", () => {
      const near = new Date(NOW.getTime() - 3600_000).toISOString();
      const old = new Date(NOW.getTime() - 100 * 3600_000).toISOString();
      const item = (id: string, kind: string, project: string | null, time: string) =>
        db
          .insert(chatItems)
          .values({ itemId: id, kind: kind, data: "{}", project: project, at: time })
          .run();
      item("a", "kullanici", "workspace", near);
      item("b", "asistan", "workspace", near); // Ali'nin mesajı değil
      item("c", "kullanici", null, near); // genel sohbet: proje yok
      item("d", "kullanici", "workspace", old); // pencere dışı
      db.insert(approvalCards)
        .values({
          no: 3,
          title: "Kart",
          summary: "x",
          project: "robot-projesi",
          createdAt: near,
        } as never)
        .run();
      db.insert(queueItems)
        .values({
          no: 1,
          text: "Kuyruk işi",
          projectId: "workspace",
          position: 1,
          createdAt: near,
        })
        .run();
      const s = focusDbSignals(db, NOW);
      expect(s.map((x) => [x.project, x.kind]).sort()).toEqual([
        ["robot-projesi", "onay"],
        ["workspace", "kuyruk"],
        ["workspace", "sohbet"],
      ]);
    });
  });
});
