// Web tarafı veritabanı erişimi. Migrasyonu koordinatör uygular; web yalnızca açar.
// Next dev sunucusunda modül yeniden yüklenebildiği için bağlantı globalde saklanır.
import { openDatabase, type Db } from "@workspace/db";

declare global {
  var __workspaceDb: Db | undefined;
}

export function getDb(): Db {
  if (!globalThis.__workspaceDb) {
    const path = process.env.DB_PATH;
    if (!path) {
      throw new Error("DB_PATH is not set; check the root .env file.");
    }
    globalThis.__workspaceDb = openDatabase({ path }).db;
  }
  return globalThis.__workspaceDb;
}
