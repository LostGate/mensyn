import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addQueueItem,
  cancelQueueItem,
  finishQueueItem,
  getTeamActivity,
  listQueue,
  openDatabase,
  setAutoRun,
  type Db,
} from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import {
  ACTIVITY_LIVE_MS,
  QUIET_MS,
  LAST_OUTPUT_SLICE_MS,
  TIMEOUT_MS,
  resetTeamActivity,
  writeTeamActivity,
  queueTick,
  type TeamLike,
} from "./queue-dispatcher";

const T0 = Date.parse("2026-09-27T10:00:00Z");

function fakeTeam(lastOutputAt: number, open = true) {
  const sent: { id: string; text: string }[] = [];
  const team: TeamLike & { sent: typeof sent } = {
    sent,
    snapshot: () => ["koordinator", "yazilim"].map((id) => ({ id, open, lastOutputAt })),
    submit: (id, text) => {
      sent.push({ id, text });
      return open;
    },
  };
  return team;
}

describe("iş kuyruğu dağıtıcısı", () => {
  let dir: string;
  let db: Db;
  let close: () => void;

  beforeEach(() => {
    resetTeamActivity();
    dir = mkdtempSync(join(tmpdir(), "kuyruk-"));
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

  it("ekip sessizse sıradakini koordinatöre verir, kapanınca sonrakine geçer", () => {
    addQueueItem(db, { text: "Birinci iş", projectId: "robot-projesi" });
    addQueueItem(db, { text: "İkinci iş" });
    const team = fakeTeam(T0 - QUIET_MS - 1);

    expect(queueTick(db, team, T0)).toEqual({ kind: "basladi", no: 1 });
    expect(team.sent[0]!.id).toBe("koordinator");
    expect(team.sent[0]!.text).toContain("[Queue #1 · project: robot-projesi] Birinci iş");
    expect(team.sent[0]!.text).toContain("kuyruk bitti 1");

    // Sürerken ikinci verilmez.
    expect(queueTick(db, team, T0 + 1000)).toEqual({ kind: "yok" });

    finishQueueItem(db, 1, "bitti", "tamam");
    expect(queueTick(db, team, T0 + 2000)).toEqual({ kind: "basladi", no: 2 });
    expect(listQueue(db).map((i) => i.status)).toEqual(["bitti", "suruyor"]);
  });

  it("ekip çalışıyorsa, otomatik kapalıysa ya da terminal kapalıysa beklemede kalır", () => {
    addQueueItem(db, { text: "İş" });
    expect(queueTick(db, fakeTeam(T0 - 1000), T0).kind).toBe("yok");
    expect(queueTick(db, fakeTeam(T0 - QUIET_MS - 1, false), T0).kind).toBe("yok");
    setAutoRun(db, false);
    expect(queueTick(db, fakeTeam(T0 - QUIET_MS - 1), T0).kind).toBe("yok");
    expect(listQueue(db)[0]!.status).toBe("bekliyor");
  });

  it("zaman aşımında takıldı sayar ve ekip durumunu yazar", () => {
    addQueueItem(db, { text: "Uzun iş" });
    const team = fakeTeam(T0 - QUIET_MS - 1);
    queueTick(db, team, T0);
    expect(queueTick(db, team, T0 + TIMEOUT_MS + 1)).toEqual({ kind: "zaman_asimi", no: 1 });
    expect(listQueue(db)[0]!.status).toBe("takildi");

    const activity = getTeamActivity(db);
    expect(activity?.members.koordinator).toMatchObject({ open: true, running: false });
  });

  it("onay bekleyen görev kuyruğu tıkamaz; başlamış görev iptal edilemez", () => {
    addQueueItem(db, { text: "Push gerektiren iş" });
    addQueueItem(db, { text: "Sonraki" });
    const team = fakeTeam(T0 - QUIET_MS - 1);
    queueTick(db, team, T0);
    expect(cancelQueueItem(db, listQueue(db)[0]!.id)).toBe(false);
    finishQueueItem(db, 1, "onay_bekliyor", "push onayı");
    expect(queueTick(db, team, T0 + 1000)).toEqual({ kind: "basladi", no: 2 });
  });

  it("SDK koordinatörü: meşgulken beklemez, boşalınca hemen verir; durumu `busy`den yazar", () => {
    addQueueItem(db, { text: "Sohbetten iş" });
    let busy = true;
    const sent: string[] = [];
    const team: TeamLike = {
      snapshot: () => [
        { id: "koordinator", open: true, lastOutputAt: T0 - 1000, busy },
        { id: "yazilim", open: true, lastOutputAt: T0 - QUIET_MS - 1 },
      ],
      submit: (_id, text) => {
        sent.push(text);
        return true;
      },
    };
    expect(queueTick(db, team, T0).kind).toBe("yok");
    expect(getTeamActivity(db)?.members.koordinator).toMatchObject({ running: true });
    busy = false;
    // Son çıktı 1 sn önce olsa da SDK boşta diyorsa sessizlik beklenmez.
    expect(queueTick(db, team, T0)).toEqual({ kind: "basladi", no: 1 });
    expect(sent[0]).toContain("[Queue #1]");
  });

  it("projeli görev koordinatörün o projedeki oturumuna gider, projesiz görev genele", () => {
    addQueueItem(db, { text: "Roblox işi", projectId: "oyun-projesi" });
    addQueueItem(db, { text: "Genel iş" });
    const target: (string | null | undefined)[] = [];
    const team: TeamLike = {
      snapshot: () => [{ id: "koordinator", open: true, lastOutputAt: 0, busy: false }],
      submit: (_id, _text, project) => {
        target.push(project);
        return true;
      },
    };
    expect(queueTick(db, team, T0)).toEqual({ kind: "basladi", no: 1 });
    finishQueueItem(db, 1, "bitti", "tamam");
    expect(queueTick(db, team, T0 + 1000)).toEqual({ kind: "basladi", no: 2 });
    expect(target).toEqual(["oyun-projesi", null]);
  });

  it("ekip etkinliği değişince hemen, değişmezse yalnız canlılık aralığında yazılır", () => {
    let busy = false;
    const team: TeamLike = {
      snapshot: () => [{ id: "yazilim", open: true, lastOutputAt: T0, busy }],
      submit: () => true,
    };
    expect(writeTeamActivity(db, team, T0)).toBe(true);
    expect(writeTeamActivity(db, team, T0 + 500)).toBe(false);
    busy = true;
    expect(writeTeamActivity(db, team, T0 + 1000)).toBe(true);
    expect(getTeamActivity(db)?.members.yazilim).toMatchObject({ running: true });
    expect(getTeamActivity(db)?.updated).toBe(new Date(T0 + 1000).toISOString());
    expect(writeTeamActivity(db, team, T0 + 1000 + ACTIVITY_LIVE_MS)).toBe(true);
  });

  it("son çıktı damgası dilime yuvarlanır; dilim içindeki çıktı kaydı değiştirmez", () => {
    let lastOutputAt = T0 + 100;
    const team: TeamLike = {
      snapshot: () => [{ id: "yazilim", open: true, lastOutputAt, busy: true }],
      submit: () => true,
    };
    expect(writeTeamActivity(db, team, T0 + 200)).toBe(true);
    expect(getTeamActivity(db)?.members.yazilim?.lastOutput).toBe(new Date(T0).toISOString());
    lastOutputAt = T0 + 2500;
    expect(writeTeamActivity(db, team, T0 + 2600)).toBe(false);
    lastOutputAt = T0 + LAST_OUTPUT_SLICE_MS + 10;
    expect(writeTeamActivity(db, team, T0 + LAST_OUTPUT_SLICE_MS + 20)).toBe(true);
    expect(getTeamActivity(db)?.members.yazilim?.lastOutput).toBe(
      new Date(T0 + LAST_OUTPUT_SLICE_MS).toISOString(),
    );
  });
});
