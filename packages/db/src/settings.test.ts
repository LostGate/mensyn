import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LEGACY_SETTING_KEYS,
  LEGACY_SETTING_PREFIXES,
  UPDATE_RECORD_KEY,
  USAGE_WARN_KEY_PREFIX,
} from "@workspace/shared";
import { openDatabase, type Db } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { settings } from "./schema";
import { deleteSetting, readSetting, writeSetting } from "./settings";

let dir: string;
let db: Db;
let close: () => void;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "settings-"));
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

const keys = () =>
  db
    .select()
    .from(settings)
    .all()
    .map((r) => r.key)
    .sort();

describe("settings keys with legacy fallback", () => {
  it("reads a value stored under the old key", () => {
    db.insert(settings).values({ key: "guncelleme", value: "old" }).run();
    expect(readSetting(db, UPDATE_RECORD_KEY)).toBe("old");
  });

  it("prefers the new key when both exist", () => {
    db.insert(settings)
      .values([
        { key: "guncelleme", value: "old" },
        { key: UPDATE_RECORD_KEY, value: "new" },
      ])
      .run();
    expect(readSetting(db, UPDATE_RECORD_KEY)).toBe("new");
  });

  it("writes the new key and keeps the old row for a rolled-back old build", () => {
    db.insert(settings).values({ key: "guncelleme", value: "old" }).run();
    writeSetting(db, UPDATE_RECORD_KEY, "fresh");
    expect(keys()).toContain("guncelleme");
    expect(readSetting(db, UPDATE_RECORD_KEY)).toBe("fresh");
  });

  it("handles prefixed keys", () => {
    db.insert(settings).values({ key: "kullanim_uyari_week", value: "m" }).run();
    expect(readSetting(db, USAGE_WARN_KEY_PREFIX + "week")).toBe("m");
    expect(deleteSetting(db, USAGE_WARN_KEY_PREFIX + "week")).toBe(true);
    expect(keys()).not.toContain("kullanim_uyari_week");
  });

  it("maps every old key to a distinct new key", () => {
    const all = [...Object.values(LEGACY_SETTING_KEYS), ...Object.values(LEGACY_SETTING_PREFIXES)];
    expect(new Set(all).size).toBe(all.length);
  });
});
