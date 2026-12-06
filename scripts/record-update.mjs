// update.ps1'in sonucunu arayüzün okuyacağı ayara yazar (settings.update_record; eski ad: guncelleme).
// Kullanım: node scripts/record-update.mjs <DB_PATH> <status> <commit> <message>
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(root, "package.json"));
const Database = require("better-sqlite3");

const [dbPath, status, commit, message] = process.argv.slice(2);
const db = new Database(dbPath);
db.pragma("busy_timeout = 5000");
const value = JSON.stringify({ status, commit, message, time: new Date().toISOString() });
db.prepare(
  "insert into settings (key, value) values ('update_record', ?) on conflict(key) do update set value = excluded.value",
).run(value);
// Güncelleme sırasında hâlâ çalışan eski koordinatör yalnız eski satırı (guncelleme, eski alan adlarıyla) okur;
// bu yüzden aynı kayıt orada da tutulur. Yeni okuyucu yeni satırı tercih eder, yeni yazıcı eskisini siler.
db.prepare(
  "insert into settings (key, value) values ('guncelleme', ?) on conflict(key) do update set value = excluded.value",
).run(JSON.stringify({ durum: status, commit, mesaj: message, zaman: new Date().toISOString() }));
db.close();
