// Yarıda kalan güncelleme (2026-10-10 02:15 olayı): uyku engeli betikte, takılan kayıt hata olarak düşer.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, openDatabase, settings, type Db, readSetting } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { repoRoot } from "./env";
import { STALL_MS, dropStuckUpdate } from "./update-stall";
import { recordUpdate } from "./pipeline/deploy";
import { parseLiveUpdateRecord, UPDATE_RECORD_KEY } from "@workspace/shared";

let dir: string;
let db: Db;
let close: () => void;
const T0 = Date.parse("2026-10-09T23:15:13Z");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "takilma-"));
  const o = openDatabase({ path: join(dir, "w.db"), migrationsFolder: defaultMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
});

afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

function writeRecord(status: string, time: number) {
  // Eski kayıt biçimi (eski anahtar, eski alan adları): okuyucu ikisini de kabul eder.
  const value = JSON.stringify({
    durum: status,
    commit: "98208d6",
    mesaj: "x",
    zaman: new Date(time).toISOString(),
  });
  db.insert(settings).values({ key: "guncelleme", value }).run();
}
const record = () =>
  JSON.parse(
    db
      .select()
      .from(settings)
      .all()
      .find((s) => s.key === "update_record")!.value,
  ) as {
    status: string;
    message: string;
  };

describe("takılan güncelleme", () => {
  it("süren kayıt TAKILMA_MS geçince hata olur, bildirim gider; bir kez", () => {
    writeRecord("suruyor", T0);
    expect(dropStuckUpdate(db, "91cdbea0000", T0 + STALL_MS - 1)).toBeNull();
    expect(parseLiveUpdateRecord(readSetting(db, UPDATE_RECORD_KEY))?.status).toBe("suruyor");

    const message = dropStuckUpdate(db, "91cdbea0000", T0 + 9 * 3_600_000);
    expect(message).toContain("was interrupted (98208d6)");
    expect(message).toContain("91cdbea");
    expect(record()).toMatchObject({ status: "basarisiz", message });
    const b = db.select().from(chatMessages).all();
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ role: "bildirim", content: message });

    expect(dropStuckUpdate(db, "91cdbea0000", T0 + 10 * 3_600_000)).toBeNull();
    expect(db.select().from(chatMessages).all()).toHaveLength(1);
  });

  it("biten ya da kaydı olmayan güncellemeye dokunmaz; planlandi da takılabilir", () => {
    expect(dropStuckUpdate(db, null, T0)).toBeNull();
    recordUpdate(db, "basarili", "tamam", "abc");
    expect(dropStuckUpdate(db, null, Date.now() + 3_600_000)).toBeNull();
    recordUpdate(db, "planlandi", "başlıyor", "abc");
    expect(dropStuckUpdate(db, null, Date.now() + STALL_MS)).toContain("was interrupted");
  });

  it("güncelleme betikleri servisleri durdurmadan önce uyku engeli alır", () => {
    for (const name of ["live-update.ps1", "update.ps1"]) {
      const text = readFileSync(join(repoRoot, "scripts", name), "utf8");
      const obstacle = text.indexOf("SetThreadExecutionState([uint32]2147483648 -bor [uint32]1)");
      expect(obstacle, name).toBeGreaterThan(0);
      expect(obstacle, name).toBeLessThan(text.indexOf("stop.ps1"));
    }
  });
});
