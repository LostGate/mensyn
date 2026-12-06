import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatMessages, openDatabase, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { emptyInbox, processInbox, readRecord } from "./inbox";
import { payloadFor } from "./push";

describe("gelen kutusu", () => {
  let dir: string;
  let box: string;
  let db: Db;
  let sqlite: { close(): void };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gk-"));
    box = join(dir, "gelen-kutusu");
    mkdirSync(box);
    ({ db, sqlite } = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    }));
  });
  afterEach(() => {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const line = (o: unknown) =>
    appendFileSync(join(box, "video-projesi.jsonl"), JSON.stringify(o) + "\n");

  it("kayıt doğrulama: bozuk, eksik ve bildirim olmayan satırlar (eski ekip satırları dahil) atlanır", () => {
    expect(readRecord("{bozuk")).toBeNull();
    expect(readRecord(JSON.stringify({ tur: "bildirim" }))).toBeNull();
    expect(readRecord(JSON.stringify({ tur: "ekip", rol: "tasarimci", metin: "x" }))).toBeNull();
    expect(readRecord(JSON.stringify({ tur: "bildirim", baslik: "a" }))).toEqual({
      tur: "bildirim",
      kaynak: "External app",
      baslik: "a",
      govde: "",
    });
  });

  it("bildirim sohbete düşer (dış kaynak işaretiyle), kuyruk boşalır; telefona tam gövdeyle gider", () => {
    const description = `What if?\n\n#whatif ${"x".repeat(1500)}`;
    line({
      tur: "bildirim",
      kaynak: "Video Projesi",
      baslik: "Video Projesi — TikTok taslağı hazır: What if?",
      govde: description,
    });
    line({
      tur: "ekip",
      kaynak: "Video Projesi",
      rol: "tasarimci",
      metin: "Workspace ekibine gitmez",
    });
    expect(processInbox(db, box)).toBe(1);
    const rows = db.select().from(chatMessages).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.role).toBe("bildirim");
    expect(rows[0]?.actions).toEqual([{ kind: "dis", source: "Video Projesi" }]);
    expect(readdirSync(box)).toEqual([]);
    const p = payloadFor(rows[0]!.content, rows[0]!.actions, rows[0]!.id);
    expect(p.title).toBe("Video Projesi — TikTok taslağı hazır: What if?");
    expect(p.body).toContain("#whatif");
    expect(p.body.length).toBeGreaterThan(180);
    expect(p.url).toBe("/");
    expect(processInbox(db, box)).toBe(0);
  });

  it("yarıda kalan (taşınmış) kuyruk da okunur; Workspace kapalıyken biriken satırlar sırayla gelir", () => {
    writeFileSync(
      join(box, "eski.jsonl.123.isleniyor"),
      JSON.stringify({ tur: "bildirim", baslik: "1" }) + "\n",
    );
    line({ tur: "bildirim", baslik: "2" });
    line({ tur: "bildirim", baslik: "3" });
    expect(emptyInbox(box).map((k) => k.baslik)).toEqual(["1", "2", "3"]);
    expect(emptyInbox(join(dir, "yok"))).toEqual([]);
    expect(existsSync(join(box, "eski.jsonl.123.isleniyor"))).toBe(false);
  });
});
