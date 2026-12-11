// 0021_english_names: Türkçe tablo/sütun adları İngilizceye; açılışta yedek, idempotent, geri dönüşlü.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error -- tipsiz .mjs betiği
import { downgrade } from "../../../scripts/db-downgrade.mjs";
import { openDatabase } from "./client";
import { exampleMigrationsFolder } from "./migrations";
import * as schema from "./schema";
import { approvalCards, chatItems, pathRecords, stageItems, stages, todos } from "./schema";

const OLD = [
  "sohbet_ogeleri",
  "onay_kartlari",
  "yapilacaklar",
  "yol_hedefleri",
  "asamalar",
  "asama_maddeleri",
  "yol_kayitlari",
];
const NEW = [
  "chat_items",
  "approval_cards",
  "todos",
  "roadmap_goals",
  "roadmap_stages",
  "roadmap_stage_items",
  "roadmap_records",
];

function migrationsUpTo(dir: string, lastTag: string): string {
  const folder = join(dir, `drizzle-${lastTag}`);
  cpSync(exampleMigrationsFolder(), folder, { recursive: true });
  const journalPath = join(folder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  journal.entries = journal.entries.slice(
    0,
    journal.entries.findIndex((e) => e.tag === lastTag) + 1,
  );
  writeFileSync(journalPath, JSON.stringify(journal));
  return folder;
}

type Sqlite = ReturnType<typeof openDatabase>["sqlite"];
const tables = (s: Sqlite) =>
  (
    s.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
  ).map((r) => r.name);
const count = (s: Sqlite, t: string) =>
  (s.prepare(`SELECT count(*) AS n FROM \`${t}\``).get() as { n: number }).n;

/** Eski (0020) şemaya gerçekçi satırlar. */
function seedOld(s: Sqlite) {
  s.exec(`
    INSERT INTO sohbet_ogeleri (oge_id, zaman, tur, veri, proje) VALUES
      ('o1', '2026-12-01T10:00:00Z', 'kullanici', '{"id":"o1","tur":"kullanici","metin":"selam"}', 'workspace'),
      ('o2', '2026-12-01T10:01:00Z', 'soru', '{"id":"o2","tur":"soru","durum":"bekliyor"}', NULL);
    INSERT INTO onay_kartlari (id, no, baslik, ozet, proje, once, gorseller, alternatifler, eylem, rol, dal, yayin_komutu, durum, karar, "not", sonuc, olusturuldu, karar_zamani, islendi)
      VALUES ('k1', 907, 'Başlık', 'Özet', 'workspace', 'once.png', '["a.png"]', '["B"]', 'birlestir', 'calisan4', 'calisan4/x', NULL, 'onaylandi', 'onayla', 'not', 'sonuç', '2026-12-01T09:00:00Z', '2026-12-01T09:30:00Z', '2026-12-01T09:31:00Z');
    INSERT INTO yapilacaklar (id, no, baslik, "not", proje, tarih, sutun, sira, bitti, olusturuldu, guncellendi)
      VALUES ('y1', 99, 'Fatura', 'n', 'kisisel', '2026-12-05', 'yapildi', 1000, '2026-12-02T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z');
    INSERT INTO yol_kayitlari (id, proje, asama_sira, tur, metin, kaynak, olusturuldu, kapandi)
      VALUES ('workspace:k9', 'workspace', 4, 'karar', 'metin', 'kaynak', '2026-12-01T00:00:00Z', NULL);
    UPDATE asama_maddeleri SET is_no = 42 WHERE id = 'workspace:4.1';
  `);
}

describe("migrasyon 0021_english_names", () => {
  let dir: string;
  let dbPath: string;
  let old: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ws-db-en-"));
    dbPath = join(dir, "workspace.db");
    old = migrationsUpTo(dir, "0020_yol_haritasi");
    const o = openDatabase({ path: dbPath, migrationsFolder: old });
    seedOld(o.sqlite);
    o.sqlite.close();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("açılışta yedek alır, adları çevirir, satırlar birebir; yeniden açılış no-op", () => {
    const before = new Map<string, number>();
    {
      const o = openDatabase({ path: dbPath, migrationsFolder: old });
      OLD.forEach((t) => before.set(t, count(o.sqlite, t)));
      o.sqlite.close();
    }
    const { db, sqlite } = openDatabase({
      path: dbPath,
      migrationsFolder: exampleMigrationsFolder(),
    });
    const names = tables(sqlite);
    for (const t of OLD) expect(names).not.toContain(t);
    OLD.forEach((t, i) => expect(count(sqlite, NEW[i]!)).toBe(before.get(t)));

    // Veri yeni alan adlarıyla okunuyor
    expect(db.select().from(approvalCards).get()).toMatchObject({
      no: 907,
      title: "Başlık",
      summary: "Özet",
      before: "once.png",
      images: '["a.png"]',
      alternatives: '["B"]',
      action: "birlestir",
      role: "calisan4",
      branch: "calisan4/x",
      status: "onaylandi",
      decision: "onayla",
      note: "not",
      result: "sonuç",
      createdAt: "2026-12-01T09:00:00Z",
      decidedAt: "2026-12-01T09:30:00Z",
      processedAt: "2026-12-01T09:31:00Z",
    });
    expect(
      db
        .select()
        .from(todos)
        .all()
        .find((t) => t.id === "y1"),
    ).toMatchObject({
      title: "Fatura",
      note: "n",
      project: "kisisel",
      date: "2026-12-05",
      column: "yapildi",
      position: 1000,
      doneAt: "2026-12-02T00:00:00Z",
    });
    expect(
      db
        .select()
        .from(chatItems)
        .all()
        .map((r) => [r.itemId, r.kind, r.project]),
    ).toEqual([
      ["o1", "kullanici", "workspace"],
      ["o2", "soru", null],
    ]);
    expect(
      db
        .select()
        .from(stageItems)
        .all()
        .find((m) => m.id === "workspace:4.1")?.taskNo,
    ).toBe(42);
    expect(
      db
        .select()
        .from(pathRecords)
        .all()
        .find((r) => r.id === "workspace:k9")?.stagePosition,
    ).toBe(4);
    expect(db.select().from(stages).all().length).toBeGreaterThan(0);

    const backups = readdirSync(join(dir, "backups"));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^workspace-.*-before-0021_english_names\.db$/);
    sqlite.close();

    // Yedek eski şemada ve tam
    const b = openDatabase({ path: join(dir, "backups", backups[0]!), readonly: true });
    OLD.forEach((t) => expect(count(b.sqlite, t)).toBe(before.get(t)));
    b.sqlite.close();

    // Yeniden açılış: göç yok, yeni yedek yok
    const again = openDatabase({ path: dbPath, migrationsFolder: exampleMigrationsFolder() });
    expect(count(again.sqlite, "__drizzle_migrations")).toBe(22);
    again.sqlite.close();
    expect(readdirSync(join(dir, "backups"))).toHaveLength(1);
  });

  it("skipBreaking (ekip CLI'ları) ad değiştiren göçte durur, eski çalışan sürüm kırılmaz", () => {
    const o = openDatabase({
      path: dbPath,
      migrationsFolder: exampleMigrationsFolder(),
      skipBreaking: true,
    });
    expect(tables(o.sqlite)).toContain("onay_kartlari");
    expect(tables(o.sqlite)).not.toContain("approval_cards");
    o.sqlite.close();
  });

  it("geri dönüş: eski kodun journal'ıyla eski adlar ve satırlar geri gelir; yeniden ileri göç çalışır", () => {
    openDatabase({ path: dbPath, migrationsFolder: exampleMigrationsFolder() }).sqlite.close();
    const logs: string[] = [];
    const r = downgrade({
      db: dbPath,
      journal: join(old, "meta", "_journal.json"),
      down: join(exampleMigrationsFolder(), "down"),
      log: (s: string) => logs.push(s),
    });
    expect(r.undone).toEqual(["0021_english_names"]);
    const o = openDatabase({ path: dbPath, migrationsFolder: old });
    for (const t of NEW) expect(tables(o.sqlite)).not.toContain(t);
    expect(count(o.sqlite, "sohbet_ogeleri")).toBe(2);
    expect(o.sqlite.prepare("SELECT baslik, karar_zamani FROM onay_kartlari").get()).toEqual({
      baslik: "Başlık",
      karar_zamani: "2026-12-01T09:30:00Z",
    });
    expect(count(o.sqlite, "__drizzle_migrations")).toBe(21);
    o.sqlite.close();
    // ikinci kez: yapacak bir şey yok
    expect(
      downgrade({
        db: dbPath,
        journal: join(old, "meta", "_journal.json"),
        down: join(exampleMigrationsFolder(), "down"),
        log: () => {},
      }).undone,
    ).toEqual([]);
    // yeniden ileri
    const n = openDatabase({ path: dbPath, migrationsFolder: exampleMigrationsFolder() });
    expect(count(n.sqlite, "approval_cards")).toBe(1);
    n.sqlite.close();
  });

  it("şemadaki her tablo ve sütun göç sonrası DB'de birebir var", () => {
    const { sqlite } = openDatabase({ path: dbPath, migrationsFolder: exampleMigrationsFolder() });
    for (const value of Object.values(schema)) {
      if (!value || typeof value !== "object" || !("getSQL" in value)) continue;
      let cfg;
      try {
        cfg = getTableConfig(value as SQLiteTable);
      } catch {
        continue;
      }
      const cols = (
        sqlite.prepare(`PRAGMA table_info(\`${cfg.name}\`)`).all() as { name: string }[]
      ).map((c) => c.name);
      expect(cols.sort(), cfg.name).toEqual(cfg.columns.map((c) => c.name).sort());
    }
    sqlite.close();
  });
});
