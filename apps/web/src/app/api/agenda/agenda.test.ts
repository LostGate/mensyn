// Gündem uç noktaları uçtan uca: odak (oku, düzelt, serbest bırak) ve konu defteri (kapat, ertele, geri al)
// → günlük özet uç noktasının gösterdiği kart.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  logSummarySave,
  focusSignalSummaryWrite,
  openDatabase,
  summaryTraceWrite,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { GET as ozetGET } from "../daily-summary/route";
import { GET as konuGET, POST as konuPOST } from "./topic/route";
import { DELETE as odakDELETE, GET as odakGET, PUT as odakPUT } from "./focus/route";

describe("/api/agenda", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-gundem-api-"));
    const o = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = o.db;
    globalThis.__workspaceDb = db;
    close = () => o.sqlite.close();
  });
  afterEach(() => {
    globalThis.__workspaceDb = undefined;
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  const request = (body: unknown, method = "POST") =>
    new Request("http://x", { method, body: JSON.stringify(body) });

  it("odak: tek kısa cümle; düzeltme anında yansır, serbest bırakınca çıkarıma döner", async () => {
    expect(await odakGET().json()).toMatchObject({
      focus: { project: null },
      sentence: "Şu an belirgin bir odağınız yok.",
    });
    focusSignalSummaryWrite(db, {
      time: new Date().toISOString(),
      candidates: [
        { project: "workspace", name: "Workspace", score: 6, topic: "bilgi merkezi" },
        { project: "robot-projesi", name: "Sample Robotics", score: 2, topic: null },
      ],
      projects: [
        { project: "robot-projesi", name: "Sample Robotics" },
        { project: "workspace", name: "Workspace" },
      ],
    });
    const first = await odakGET().json();
    expect(first.sentence).toBe("Şu an Workspace üzerinde çalışıyorsunuz: bilgi merkezi.");
    expect(first.sentence).not.toMatch(/[\\/`#]/);
    expect(first.focus.others).toEqual([{ project: "robot-projesi", name: "Sample Robotics" }]);

    expect((await odakPUT(request({ project: "yok" }, "PUT"))).status).toBe(404);
    expect((await odakPUT(request({}, "PUT"))).status).toBe(400);
    const corrected = await (await odakPUT(request({ project: "robot-projesi" }, "PUT"))).json();
    expect(corrected).toMatchObject({
      focus: { project: "robot-projesi", source: "duzeltme" },
      sentence: "Şu an Sample Robotics üzerinde çalışıyorsunuz.",
    });
    expect((await odakGET().json()).focus.project).toBe("robot-projesi");

    const none = await (await odakPUT(request({ project: null }, "PUT"))).json();
    expect(none.focus).toMatchObject({ project: null, source: "duzeltme" });
    expect((await odakDELETE().json()).focus.source).toBe("cikarim");
  });

  it("konu: kapat → karttan düşer; geri al → geri gelir; ertele ve geçersiz istek", async () => {
    logSummarySave(db, {
      id: "gunluk-ozet-2026-11-24",
      time: new Date().toISOString(),
      kind: "gunluk_ozet",
      text: "",
      summary: {
        date: "2026-11-24",
        finished: [],
        pending: [
          { text: "Motor sürücü testini basıp denemeniz bekleniyor", source: "Sample Robotics" },
          { text: "Logo rengini seçmeniz bekleniyor", source: "Video Studio" },
        ],
        suggestions: [],
        budget: { used: 0, limit: 20, full: false },
      },
    });
    const pending = async () =>
      ((await ozetGET().json()).card.summary.pending as { text: string }[]).map((b) => b.text);
    expect(await pending()).toHaveLength(2);

    const r = await (
      await konuPOST(
        request({
          action: "kapat",
          kind: "not",
          text: "Motor sürücü testini basıp denemeniz bekleniyor",
          source: "Sample Robotics",
        }),
      )
    ).json();
    expect(r.ok).toBe(true);
    expect(await pending()).toEqual(["Logo rengini seçmeniz bekleniyor"]);
    expect((await konuGET().json()).topics).toMatchObject([
      { status: "kapandi", source: "Sample Robotics" },
    ]);

    expect((await konuPOST(request({ action: "geri-al", id: r.record.identity }))).status).toBe(
      200,
    );
    expect((await konuPOST(request({ action: "geri-al", id: r.record.identity }))).status).toBe(
      404,
    );
    expect(await pending()).toHaveLength(2);

    const e = await (
      await konuPOST(
        request({
          action: "ertele",
          kind: "not",
          text: "Logo rengini seçmeniz bekleniyor",
          source: "Video Studio",
        }),
      )
    ).json();
    expect(e.record).toMatchObject({ status: "ertelendi" });
    expect(Date.parse(e.record.end) - Date.parse(e.record.time)).toBe(24 * 3600_000);
    expect(await pending()).toEqual(["Motor sürücü testini basıp denemeniz bekleniyor"]);

    expect(
      (await konuPOST(request({ action: "kapat", kind: "bilinmeyen", text: "x" }))).status,
    ).toBe(400);
    expect(
      (await konuPOST(request({ action: "ertele", kind: "not", text: "x", hours: 0 }))).status,
    ).toBe(400);
  });

  it('özet uç noktası "değişiklik yok" gününü bildirir', async () => {
    expect((await ozetGET().json()).noChange).toBeNull();
    summaryTraceWrite(db, {
      date: "2026-11-23",
      trace: "a",
      count: 1,
      time: "2026-11-23T09:00:00Z",
      focus: null,
      finished: 0,
      noChange: "2026-11-24",
    });
    expect((await ozetGET().json()).noChange).toBe("2026-11-24");
  });
});
