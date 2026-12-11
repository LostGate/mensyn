// DB göçü geri dönüşü: kodun bilmediği (journal'da olmayan) uygulanmış göçleri `down/<tag>.sql` ile
// geri alır ve __drizzle_migrations satırını siler. Önce DB'nin kopyası alınır (VACUUM INTO).
//
// Kullanım:
//   node scripts/db-downgrade.mjs [--root <kök>] [--db <yol>] [--journal <_journal.json>] [--down <klasör>]
//        [--to <etiket>] [--backup-dir <klasör>] [--dry-run]
//   --root     sistem deposu kökü (varsayılan: bu betiğin bir üstü). .env DB_PATH ve better-sqlite3 buradan.
//   --journal  geri dönülen kodun göç günlüğü (varsayılan: <kök>/packages/db/drizzle/meta/_journal.json).
//   --down     geri dönüş SQL'leri ve manifest.json (varsayılan: <kök>/packages/db/drizzle/down).
//   --to       elle geri dönüş: bu etiket kalır, sonrakiler geri alınır (kod henüz geri alınmadan;
//              ör. --to 0020_yol_haritasi).
//
// Canlı güncelleme geri alındığında (scripts/live-update.ps1) betik ve down klasörü revert'ten önce
// geçici yere kopyalanır, revert'ten sonra eski kodun journal'ıyla çalıştırılır.
// Çıkış: 0 yapıldı ya da yapacak bir şey yok, 2 geri dönüşü bilinmeyen göç var (hiçbir şey değişmez).
import { isMainModule } from "../packages/shared/src/main-module.mjs";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { envFileFor } from "../packages/shared/src/yerlesim.mjs";

function args(argv) {
  const out = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a.startsWith("--"))
      out[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
  }
  return out;
}

function envValue(root, key) {
  const file = envFileFor(root);
  if (!existsSync(file)) return undefined;
  const m = new RegExp(`^\\s*${key}\\s*=\\s*(.*)$`, "m").exec(readFileSync(file, "utf8"));
  return m ? m[1].trim().replace(/^["']|["']$/g, "") : undefined;
}

/**
 * better-sqlite3 önce kökten (canlı güncellemede betik geçici kopyadan çalışır, kök gerçek depo), kökte
 * yoksa betiğin kendi konumundan çözülür: yanlış ya da geçici bir kök NODE_PATH'e bel bağlamasın.
 */
function loadSqlite(root) {
  try {
    return createRequire(join(root, "package.json"))("better-sqlite3");
  } catch (e) {
    if (e?.code !== "MODULE_NOT_FOUND") throw e;
    return createRequire(import.meta.url)("better-sqlite3");
  }
}

export function downgrade(opts) {
  const root = resolve(opts.root ?? join(dirname(fileURLToPath(import.meta.url)), ".."));
  const dbPath = resolve(
    opts.db ?? envValue(root, "DB_PATH") ?? join(root, "..", "data", "workspace.db"),
  );
  const journalPath =
    opts.journal ?? join(root, "packages", "db", "drizzle", "meta", "_journal.json");
  const downDir = opts.down ?? join(root, "packages", "db", "drizzle", "down");
  const log = opts.log ?? ((s) => console.log(s));
  if (!existsSync(dbPath)) {
    log(`DB yok: ${dbPath}`);
    return { undone: [], backup: null };
  }
  const journal = JSON.parse(readFileSync(journalPath, "utf8")).entries;
  const manifest = JSON.parse(readFileSync(join(downDir, "manifest.json"), "utf8"));
  const tagByWhen = new Map(Object.entries(manifest).map(([tag, when]) => [Number(when), tag]));

  let limit;
  if (opts.to) {
    const e = journal.find((x) => x.tag === opts.to);
    if (!e) throw new Error(`Etiket bulunamadı: ${opts.to}`);
    limit = Number(e.when);
  }
  const known = new Set(journal.map((x) => Number(x.when)));

  const Database = loadSqlite(root);
  const db = new Database(dbPath);
  try {
    db.pragma("busy_timeout = 5000");
    const hasTable = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
      .get();
    if (!hasTable) {
      log("Göç tablosu yok; yapacak bir şey yok.");
      return { undone: [], backup: null };
    }
    const rows = db
      .prepare("SELECT rowid AS rid, created_at FROM __drizzle_migrations ORDER BY created_at DESC")
      .all();
    const targets = rows.filter((r) =>
      limit !== undefined ? Number(r.created_at) > limit : !known.has(Number(r.created_at)),
    );
    if (!targets.length) {
      log("Geri alınacak göç yok.");
      return { undone: [], backup: null };
    }
    const plan = targets.map((r) => {
      const tag = tagByWhen.get(Number(r.created_at));
      const file = tag && join(downDir, `${tag}.sql`);
      if (!file || !existsSync(file)) {
        const err = new Error(
          `Geri dönüşü bilinmeyen göç (created_at ${r.created_at}); hiçbir şey değişmedi.`,
        );
        err.code = 2;
        throw err;
      }
      return { rid: r.rid, tag, sql: readFileSync(file, "utf8") };
    });
    log(`Geri alınacak: ${plan.map((p) => p.tag).join(", ")}`);
    if (opts.dryRun) return { undone: plan.map((p) => p.tag), backup: null, dryRun: true };

    const backupDir = opts.backupDir ?? join(dirname(dbPath), "backups");
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backup = join(backupDir, `workspace-${stamp}-before-downgrade-${plan[0].tag}.db`);
    db.prepare("VACUUM INTO ?").run(backup);
    log(`Yedek: ${backup}`);

    db.transaction(() => {
      for (const p of plan) {
        db.exec(p.sql);
        db.prepare("DELETE FROM __drizzle_migrations WHERE rowid = ?").run(p.rid);
      }
    })();
    log(`Geri alındı: ${plan.map((p) => p.tag).join(", ")}`);
    return { undone: plan.map((p) => p.tag), backup };
  } finally {
    db.close();
  }
}

if (isMainModule(import.meta.url)) {
  try {
    downgrade(args(process.argv.slice(2)));
  } catch (e) {
    console.error(String(e?.message ?? e));
    process.exit(e?.code === 2 ? 2 : 1);
  }
}
