import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles, type MigrationMeta } from "drizzle-orm/migrator";
import * as schema from "./schema";

/**
 * Eski kodu kıran göçler (tablo/sütun adı değiştirenler). Ekip terminallerinden çalışan CLI'lar
 * (todo, roadmap) `skipBreaking` verir ve bunlardan birinde durur: yoksa land ile canlı güncelleme
 * arasında bir CLI çağrısı DB'yi çevirir ve hâlâ çalışan eski koordinatör ile web kırılır. Göçü
 * koordinatör açılışı uygular. Her birinin geri dönüşü `drizzle/down/<tag>.sql` (scripts/db-downgrade.mjs).
 */
export const BREAKING_MIGRATIONS: ReadonlySet<string> = new Set(["0021_english_names"]);

export interface OpenDatabaseOptions {
  /** SQLite dosya yolu (.env DB_PATH). */
  path: string;
  /** Verilirse açılışta migrasyonlar uygulanır. Yalnızca koordinatör verir; web yalnızca okur/yazar. */
  migrationsFolder?: string;
  /** Ad değiştiren göçlerde dur (BREAKING_MIGRATIONS): koordinatör dışındaki, çalışan sürümle yan yana koşan CLI'lar. */
  skipBreaking?: boolean;
  /** Göçten önce alınan kopyanın klasörü (varsayılan: DB klasörünün `backups` alt klasörü). */
  backupDir?: string;
  /** Salt okunur açılış. */
  readonly?: boolean;
}

export interface PendingMigration extends MigrationMeta {
  tag: string;
}

/** Klasördeki göçler, journal etiketleriyle (readMigrationFiles etiket vermiyor; sıra aynı). */
export function readTaggedMigrations(migrationsFolder: string): PendingMigration[] {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  ) as {
    entries: { tag: string; when: number }[];
  };
  const files = readMigrationFiles({ migrationsFolder });
  return files.map((m, i) => {
    const entry = journal.entries[i];
    if (!entry || entry.when !== m.folderMillis)
      throw new Error(`Göç günlüğü ile dosyalar uyuşmuyor (${i})`);
    return { ...m, tag: entry.tag };
  });
}

/** Uygulanacak göçler: son uygulanandan sonrakiler; `skipBreaking` ile ilk kırıcı göçte kesilir (boş DB'de kesilmez). */
export function pendingMigrations(
  sqlite: Database.Database,
  all: PendingMigration[],
  skipBreaking: boolean,
): PendingMigration[] {
  const hasTable = sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  const last = hasTable
    ? (sqlite
        .prepare("SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1")
        .get() as { created_at: number | string } | undefined)
    : undefined;
  const after = last ? Number(last.created_at) : -Infinity;
  const pending = all.filter((m) => m.folderMillis > after);
  if (!skipBreaking || !last) return pending;
  const cut = pending.findIndex((m) => BREAKING_MIGRATIONS.has(m.tag));
  return cut === -1 ? pending : pending.slice(0, cut);
}

/**
 * DB'nin tutarlı kopyası (WAL dahil, VACUUM INTO). Yol döner. İçinde kullanıcı tablosu olmayan
 * (yeni kurulmuş) DB'de kopya alınmaz, null döner.
 */
export function backupDatabase(
  sqlite: Database.Database,
  dbPath: string,
  dir: string,
  label: string,
): string | null {
  const userTables = sqlite
    .prepare(
      "SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations'",
    )
    .get() as { n: number };
  if (userTables.n === 0) return null;
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const name = basename(dbPath, extname(dbPath)) || "workspace";
  const target = join(dir, `${name}-${stamp}-before-${label}.db`);
  if (existsSync(target)) throw new Error(`Yedek zaten var: ${target}`);
  sqlite.prepare("VACUUM INTO ?").run(target);
  return target;
}

export function openDatabase(options: OpenDatabaseOptions) {
  mkdirSync(dirname(options.path), { recursive: true });
  const sqlite = new Database(options.path, { readonly: options.readonly ?? false });
  if (!options.readonly) {
    sqlite.pragma("journal_mode = WAL");
  }
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = drizzle(sqlite, { schema });
  if (options.migrationsFolder) {
    const all = readTaggedMigrations(options.migrationsFolder);
    const pending = pendingMigrations(sqlite, all, options.skipBreaking ?? false);
    if (pending.length > 0) {
      // Kırıcı göçten önce kopya: geri dönüşün ikinci yolu (scripts/db-downgrade.mjs birincisi).
      if (pending.some((m) => BREAKING_MIGRATIONS.has(m.tag))) {
        const label = pending.find((m) => BREAKING_MIGRATIONS.has(m.tag))!.tag;
        backupDatabase(
          sqlite,
          options.path,
          options.backupDir ?? join(dirname(options.path), "backups"),
          label,
        );
      }
      // drizzle'ın migrate()'i ile aynı yol, yalnız süzülmüş listeyle (tek işlem, hata olursa geri sarılır).
      const internal = db as unknown as {
        dialect: { migrate(m: MigrationMeta[], s: unknown, c: { migrationsFolder: string }): void };
        session: unknown;
      };
      internal.dialect.migrate(pending, internal.session, {
        migrationsFolder: options.migrationsFolder,
      });
    }
  }
  return { db, sqlite };
}

export type Db = ReturnType<typeof openDatabase>["db"];
