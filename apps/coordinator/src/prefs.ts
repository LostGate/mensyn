// Direktör tercihleri: okuma/yazma (şema `@workspace/shared/preferences`).
import { type Db, readSetting, writeSetting } from "@workspace/db";
import { address, PREFERENCES_KEY, parsePreferences, type Preferences } from "@workspace/shared";

export function readPreferences(db: Db): Preferences {
  return parsePreferences(readSetting(db, PREFERENCES_KEY));
}

export function writePreferences(db: Db, prefs: Preferences): void {
  const value = JSON.stringify(prefs);
  writeSetting(db, PREFERENCES_KEY, value);
}

/** Ekibe (planlama ve yürütme) verilen "Direktör'ün genel tercihleri" bölümü; not yoksa boş. */
export function preferenceNotesForTeam(db: Db): string {
  const { notes } = readPreferences(db);
  if (notes.length === 0) return "";
  return [
    `### ${address()}'s general preferences (follow in every task)`,
    ...notes.map((n) => `- ${n}`),
  ].join("\n");
}
