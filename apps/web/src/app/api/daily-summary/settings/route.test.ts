// Ayar uçtan uca: menüdeki aç/kapa ve saat → Direktör tercihleri → koordinatörün zamanlayıcısı okur.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { isSummaryTime } from "../../../../../../coordinator/src/daily-summary";
import { GET, PUT } from "./route";

describe("/api/daily-summary/settings", () => {
  let dir: string;
  let db: Db;
  let close: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-gunluk-ozet-"));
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

  const request = (body: unknown) =>
    PUT(new Request("http://x", { method: "PUT", body: JSON.stringify(body) }));

  it("varsayılan açık ve 12:00; değişiklik zamanlayıcıya yansır", async () => {
    expect(await GET().json()).toEqual({ enabled: true, time: "12:00" });
    const hour13 = new Date("2026-11-16T13:00:00+03:00");
    expect(isSummaryTime(db, hour13)).toBe(true);

    expect(await (await request({ time: "14:00" })).json()).toEqual({
      enabled: true,
      time: "14:00",
    });
    expect(isSummaryTime(db, hour13)).toBe(false);

    await request({ enabled: false });
    expect(isSummaryTime(db, new Date("2026-11-16T15:00:00+03:00"))).toBe(false);
    expect(await GET().json()).toEqual({ enabled: false, time: "14:00" });
  });

  it("geçersiz saati reddeder", async () => {
    expect((await request({ time: "25:00" })).status).toBe(400);
  });
});
