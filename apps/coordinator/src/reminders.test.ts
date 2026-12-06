import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, openDatabase, projects, reminders, tasks, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { istanbulToUtc, nextOccurrence, utcToIstanbul } from "@workspace/shared";
import { chatToolHandlers } from "./chat/tools";
import { runDueReminders } from "./reminders";

describe("hatırlatıcı zamanları (İstanbul, UTC+3)", () => {
  it("yerel saat ↔ UTC", () => {
    expect(istanbulToUtc("2026-09-28 10:00")).toBe("2026-09-28T07:00:00.000Z");
    expect(utcToIstanbul("2026-09-28T07:00:00.000Z")).toBe("2026-09-28 10:00");
    expect(() => istanbulToUtc("yarın 10")).toThrow();
  });

  it("tekrar kuralları", () => {
    const market = new Date("2026-09-27T12:00:00Z"); // pazar 15:00 İstanbul
    expect(nextOccurrence({ rule: "gunluk", time: "09:00" }, market)).toBe(
      "2026-09-28T06:00:00.000Z",
    );
    expect(nextOccurrence({ rule: "gunluk", time: "16:00" }, market)).toBe(
      "2026-09-27T13:00:00.000Z",
    );
    expect(nextOccurrence({ rule: "haftalik", day: 5, time: "08:30" }, market)).toBe(
      "2026-10-02T05:30:00.000Z",
    );
    const friday = new Date("2026-10-02T15:00:00Z"); // cuma 18:00
    expect(nextOccurrence({ rule: "hafta_ici", time: "09:00" }, friday)).toBe(
      "2026-10-05T06:00:00.000Z",
    );
    expect(
      nextOccurrence({ rule: "aylik", day: 31, time: "09:00" }, new Date("2026-11-05T00:00:00Z")),
    ).toBe("2026-11-30T06:00:00.000Z");
    expect(nextOccurrence({ rule: "yok", time: "09:00" }, market)).toBeNull();
  });
});

describe("hatırlatıcılar", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let h: ReturnType<typeof chatToolHandlers>;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-hat-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    db.insert(projects)
      .values({
        id: "p",
        slug: "robot-projesi",
        name: "Örnek Proje",
        category: "aktif",
        priority: 1,
        repoPath: dir,
      })
      .run();
    h = chatToolHandlers({ db, projectId: null, addAction: () => {}, outputsDir: dir });
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("bir kerelik hatırlatma zamanında sohbete düşer ve kapanır", async () => {
    const r = await h.hatirlaticiKur({
      metin: "Motor sürücüsünü sipariş et",
      tur: "hatirlatma",
      zaman: "2099-01-01 10:00",
      repeat: "yok",
    });
    expect(r.isError).toBeUndefined();
    expect(runDueReminders(db, new Date("2099-01-01T06:59:00Z"))).toHaveLength(0);
    expect(runDueReminders(db, new Date("2099-01-01T07:00:30Z"))).toHaveLength(1);
    expect(db.select().from(chatMessages).get()!.content).toBe(
      "Reminder: Motor sürücüsünü sipariş et",
    );
    expect(db.select().from(reminders).get()!.active).toBe(false);
  });

  it("tekrarlayan görev: zamanı gelince görev açılır, bir sonraki haftaya kurulur", async () => {
    await h.hatirlaticiKur({
      metin: "Robot kolu haftalık durum raporu hazırla",
      tur: "gorev",
      repeat: "haftalik",
      gun: 1,
      hour: "09:00",
      proje: "robot-projesi",
    });
    const rem = db.select().from(reminders).get()!;
    const at = new Date(Date.parse(rem.nextAt) + 1000);
    const runs = runDueReminders(db, at);
    expect(runs[0]!.taskId).toBeTruthy();
    expect(db.select().from(tasks).get()).toMatchObject({ projectId: "p", status: "talep" });
    const after = db.select().from(reminders).get()!;
    expect(after.active).toBe(true);
    expect(Date.parse(after.nextAt) - Date.parse(rem.nextAt)).toBe(7 * 86_400_000);
  });

  it("geçmiş zaman ve biçimsiz saat reddedilir; liste ve kapatma", async () => {
    expect(
      (
        await h.hatirlaticiKur({
          metin: "x",
          tur: "hatirlatma",
          zaman: "2020-01-01 10:00",
          repeat: "yok",
        })
      ).isError,
    ).toBe(true);
    expect(
      (await h.hatirlaticiKur({ metin: "x", tur: "hatirlatma", repeat: "gunluk", hour: "25:00" }))
        .isError,
    ).toBe(true);
    await h.hatirlaticiKur({ metin: "Su iç", tur: "hatirlatma", repeat: "gunluk", hour: "14:00" });
    const list = await h.hatirlaticiListele();
    expect(list.content[0]!.text).toContain("her gün 14:00");
    const id = db.select().from(reminders).get()!.id;
    await h.hatirlaticiKapat({ reminder: id.slice(0, 8) });
    expect((await h.hatirlaticiListele()).content[0]!.text).toBe("There are no active reminders.");
  });
});
