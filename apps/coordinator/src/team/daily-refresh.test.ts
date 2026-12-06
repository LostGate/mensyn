import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, queueItems, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import type { Logger } from "../logger";
import { POSTPONEMENT_MS, LogRefresh, REFRESH_NOTE } from "./daily-refresh";

const log = { info() {}, warn() {}, debug() {}, error() {} } as unknown as Logger;
/** İstanbul saati (UTC+3) → epoch ms. */
const ist = (s: string) => Date.parse(`${s}+03:00`);

describe("günlük oturum yenileme", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  let now: number;
  let coordBusy: boolean;
  let teamBusy: boolean;
  let lastOutput: number;
  let refreshed: string[];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-yenile-"));
    const opened = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    db = opened.db;
    close = () => opened.sqlite.close();
    coordBusy = false;
    teamBusy = false;
    lastOutput = 0;
    refreshed = [];
  });
  afterEach(() => {
    close();
    rmSync(dir, { recursive: true, force: true });
  });

  function setup() {
    return new LogRefresh({
      db,
      log,
      now: () => now,
      coordinator: {
        snapshot: () => ({ busy: coordBusy, lastOutputAt: lastOutput }),
        yenile: (not) => refreshed.push(`koordinator:${not}`),
      },
      ekip: {
        snapshot: () => [{ busy: teamBusy, lastOutputAt: 0 }],
        yenileHepsi: () => refreshed.push("ekip"),
      },
    });
  }

  it("canlıya alındığı gün yenilemez; ertesi gün 05:00'te boştaysa bir kez yeniler", () => {
    const y = setup();
    now = ist("2026-09-28T14:00:00");
    expect(y.tick()).toBe("ilk");
    now = ist("2026-09-28T23:00:00");
    expect(y.tick()).toBe("yok");
    now = ist("2026-09-29T04:59:00");
    expect(y.tick()).toBe("yok");
    now = ist("2026-09-29T05:00:00");
    expect(y.tick()).toBe("yenilendi");
    expect(refreshed).toEqual(["ekip", `koordinator:${REFRESH_NOTE}`]);
    now = ist("2026-09-29T05:01:00");
    expect(y.tick()).toBe("yok");
    now = ist("2026-09-29T18:00:00");
    expect(y.tick()).toBe("yok");
    expect(refreshed).toHaveLength(2);
  });

  it("ilk çalıştırma 05:00'ten önceyse aynı sabah yeniler", () => {
    const y = setup();
    now = ist("2026-09-29T03:00:00");
    expect(y.tick()).toBe("ilk");
    now = ist("2026-09-29T05:00:00");
    expect(y.tick()).toBe("yenilendi");
  });

  it("biri çalışıyorsa 30 dk erteler, arada denemez; boşalınca yeniler", () => {
    const y = setup();
    now = ist("2026-09-28T12:00:00");
    y.tick();
    teamBusy = true;
    now = ist("2026-09-29T05:00:00");
    expect(y.tick()).toBe("ertelendi");
    teamBusy = false;
    now += POSTPONEMENT_MS - 60_000;
    expect(y.tick()).toBe("yok");
    now += 60_000;
    expect(y.tick()).toBe("yenilendi");
  });

  it("koordinatör yakın zamanda çıktı ürettiyse ya da kuyrukta süren iş varsa erteler", () => {
    const y = setup();
    now = ist("2026-09-28T12:00:00");
    y.tick();
    now = ist("2026-09-29T05:00:00");
    lastOutput = now - 30_000;
    expect(y.tick()).toBe("ertelendi");
    lastOutput = 0;
    db.insert(queueItems)
      .values({ id: "q1", no: 1, text: "iş", status: "suruyor", position: 1 })
      .run();
    now += POSTPONEMENT_MS;
    expect(y.tick()).toBe("ertelendi");
    expect(refreshed).toEqual([]);
  });

  it("05:00–08:00 arasında boşa çıkılmazsa gün ortasında yenilemez, o günü atlar", () => {
    const y = setup();
    now = ist("2026-10-08T12:00:00");
    y.tick();
    teamBusy = true;
    now = ist("2026-10-09T05:00:00");
    expect(y.tick()).toBe("ertelendi");
    now = ist("2026-10-09T07:45:00");
    expect(y.tick()).toBe("ertelendi");
    teamBusy = false;
    now = ist("2026-10-09T08:15:00");
    expect(y.tick()).toBe("atlandi");
    now = ist("2026-10-09T12:14:00");
    expect(y.tick()).toBe("yok");
    expect(refreshed).toEqual([]);
    now = ist("2026-10-10T05:00:00");
    expect(y.tick()).toBe("yenilendi");
  });
});
