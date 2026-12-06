import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { closeOpenChatItems, listChatItems, upsertChatItem } from "./sohbet";

describe("sohbet kaydı", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("öğeyi ekler, aynı kimlikle günceller, sırayı korur ve yarım yanıtı kapatır", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-sohbet-"));
    const { db, sqlite } = openDatabase({
      path: join(dir, "test.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    const time = "2026-09-27T10:00:00.000Z";
    upsertChatItem(db, { id: "k1", at: time, kind: "kullanici", text: "merhaba" });
    upsertChatItem(db, { id: "a1", at: time, kind: "asistan", text: "Mer", done: false });
    upsertChatItem(db, { id: "a1", at: time, kind: "asistan", text: "Merhaba!", done: false });
    upsertChatItem(db, { id: "e1", at: time, kind: "ekip", from: "arge", text: "rapor hazır" });

    expect(listChatItems(db).map((o) => o.id)).toEqual(["k1", "a1", "e1"]);
    expect(listChatItems(db)[1]).toMatchObject({ text: "Merhaba!", done: false });
    expect(listChatItems(db, 2).map((o) => o.id)).toEqual(["a1", "e1"]);

    expect(closeOpenChatItems(db)).toBe(1);
    expect(listChatItems(db)[1]).toMatchObject({ done: true });
    sqlite.close();
  });
});
