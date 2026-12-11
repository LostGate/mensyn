import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, meetings, openDatabase, projects, tasks, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Env } from "@workspace/shared";
import { createQuestion } from "./db/tasks";
import { collectAgenda, dueMeeting, holdMeeting, localParts, type ReportWriter } from "./meetings";
import type { Context } from "./pipeline/context";

// 2026-09-28 pazartesi, 2026-09-29 salı (İstanbul UTC+3).
const at = (iso: string) => new Date(iso);

describe("toplantı zamanlaması", () => {
  let dir: string;
  let db: Db;
  let ctx: Context;
  let close: () => void;
  const written: string[] = [];
  const writer: ReportWriter = async (_c, kind, agenda) => {
    written.push(kind);
    return `Rapor (${kind}): ${agenda.finished.length} biten, ${agenda.questions.length} soru`;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-top-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    ctx = { db, env: { WORKSPACE_ROOT: dir } as Env, log: pino({ level: "silent" }) };
    written.length = 0;
    db.insert(projects)
      .values({
        id: "p",
        slug: "kol",
        name: "Sample Robotics",
        category: "aktif",
        priority: 1,
        repoPath: dir,
      })
      .run();
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("İstanbul saatiyle gün, saat ve hafta günü", () => {
    expect(localParts(at("2026-09-28T06:30:00Z"))).toEqual({
      date: "2026-09-28",
      hour: 9,
      minute: 30,
      weekday: 1,
    });
    expect(localParts(at("2026-09-28T22:30:00Z")).date).toBe("2026-09-29");
  });

  it("09:00'dan önce yok; pazartesi haftalık, diğer günler günlük", () => {
    expect(dueMeeting(db, at("2026-09-29T05:59:00Z"))).toBeNull();
    expect(dueMeeting(db, at("2026-09-29T06:00:00Z"))).toBe("gunluk");
    expect(dueMeeting(db, at("2026-09-28T06:10:00Z"))).toBe("haftalik");
  });

  it("gündem boşsa kart yazılmaz ama gün kapanır; doluysa rapor + toplu soru kartları", async () => {
    const now = at("2026-09-29T06:05:00Z");
    expect(await holdMeeting(ctx, "gunluk", now, writer)).toBeNull();
    expect(dueMeeting(db, at("2026-09-29T10:00:00Z"))).toBeNull();

    db.insert(tasks)
      .values({ id: "t1", projectId: "p", requestText: "x", title: "Braket", status: "yurutme" })
      .run();
    const q = createQuestion(db, "t1", "Malzeme PLA mı?", ["PLA", "PETG"], false);
    const m = await holdMeeting(ctx, "anlik", at("2026-09-29T07:00:00Z"), writer);
    expect(m?.rapor).toContain("1 soru");
    const msg = db.select().from(chatMessages).all().at(-1)!;
    expect(msg.role).toBe("bildirim");
    expect(msg.actions).toEqual([
      { kind: "toplanti", meetingId: m!.id },
      { kind: "soru", questionId: q },
    ]);
    expect(db.select().from(meetings).all()).toHaveLength(1);
  });

  it("anlık toplantı sohbete ayrı bildirim yazmadan da yapılabilir", async () => {
    db.insert(tasks)
      .values({ id: "t1", projectId: "p", requestText: "x", title: "Braket", status: "kapandi" })
      .run();
    const m = await holdMeeting(ctx, "anlik", new Date(), writer, false);
    expect(m?.actions[0]).toMatchObject({ kind: "toplanti" });
    expect(db.select().from(chatMessages).all()).toHaveLength(0);
  });

  it("rapor yazılamazsa gün kapanmaz (sonra yeniden denenir)", async () => {
    db.insert(tasks)
      .values({ id: "t1", projectId: "p", requestText: "x", title: "Braket", status: "yurutme" })
      .run();
    const failing: ReportWriter = async () => {
      throw new Error("kota");
    };
    await expect(holdMeeting(ctx, "gunluk", at("2026-09-29T06:05:00Z"), failing)).rejects.toThrow();
    expect(dueMeeting(db, at("2026-09-29T06:10:00Z"))).toBe("gunluk");
  });

  it("gündem: biten, süren, engellenen ve bekleyen onaylar", () => {
    db.insert(tasks)
      .values([
        { id: "a", projectId: "p", requestText: "x", title: "Biten iş", status: "kapandi" },
        { id: "b", projectId: "p", requestText: "x", title: "Süren iş", status: "yurutme" },
        {
          id: "c",
          projectId: "p",
          requestText: "x",
          title: "Takılan iş",
          status: "engellendi",
          error: "derleme",
        },
      ])
      .run();
    const a = collectAgenda(db, new Date(Date.now() - 86_400_000));
    expect(a.finished.map((x) => x.title)).toEqual(["Biten iş"]);
    expect(a.running.map((x) => x.title)).toEqual(["Süren iş"]);
    expect(a.blocked[0]).toMatchObject({ title: "Takılan iş", reason: "derleme" });
  });

  it("reads an old-format agenda row (rapor/veri/bitenler) with new keys", () => {
    const id = crypto.randomUUID();
    db.run(
      sql`insert into meetings (id, kind, at, agenda, decisions) values (${id}, 'gunluk', '2026-12-01T00:00:00Z', ${JSON.stringify(
        [
          {
            rapor: "r",
            veri: {
              donem: { baslangic: "a", bitis: "b" },
              bitenler: [{ baslik: "x", proje: "p", durum: "completed" }],
              sorular: [{ id: "q", soru: "s", gorev: "g", acil: true }],
              yedek: { at: "t", hata: 2 },
            },
          },
        ],
      )}, '[]')`,
    );
    const row = db.select().from(meetings).where(eq(meetings.id, id)).get()!;
    expect(row.agenda[0]).toEqual({
      report: "r",
      data: {
        period: { start: "a", end: "b" },
        finished: [{ title: "x", project: "p", status: "completed" }],
        questions: [{ id: "q", question: "s", task: "g", urgent: true }],
        backup: { at: "t", errors: 2 },
      },
    });
  });
});
