// `settings` okuma/yazma: yeni anahtar, yoksa eski (Türkçe) anahtar okunur; yazarken yalnız yeni anahtar yazılır
// (packages/shared/src/setting-keys.ts). Eski satır yazarken silinmez: canlı güncelleme geri alınırsa eski kod
// eski anahtarı okur, bayat da olsa son değerini bulur (tercihler, gündem). Yeni kod onu yeni satır varken okumaz.
import { eq } from "drizzle-orm";
import { legacySettingKey } from "@workspace/shared";
import type { Db } from "./client";
import { settings } from "./schema";

/** Yeni anahtarın değeri; yoksa eski anahtarınki. */
export function readSetting(db: Db, key: string): string | undefined {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  if (row) return row.value;
  const old = legacySettingKey(key);
  return old === undefined
    ? undefined
    : db.select().from(settings).where(eq(settings.key, old)).get()?.value;
}

/** Yeni anahtara yazar (eski anahtar satırına dokunmaz). */
export function writeSetting(db: Db, key: string, value: string): void {
  db.insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

/** Anahtarı (ve eski karşılığını) siler; bir satır silindiyse true. */
export function deleteSetting(db: Db, key: string): boolean {
  let removed = db.delete(settings).where(eq(settings.key, key)).run().changes > 0;
  const old = legacySettingKey(key);
  if (old !== undefined)
    removed = db.delete(settings).where(eq(settings.key, old)).run().changes > 0 || removed;
  return removed;
}
