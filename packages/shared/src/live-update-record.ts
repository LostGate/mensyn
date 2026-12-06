// Canlı güncellemenin son kaydı (`settings.update_record`; eski adı `guncelleme`). Betik (scripts/record-update.mjs) ve
// koordinatör yazar. Eski kayıtlar `durum/mesaj/zaman` alanlarıyla okunur (alan 12).
import { withNewKeys, type KeyTable } from "./legacy-keys";
import type { VersionSummary } from "./chat";

export interface LiveUpdateRecord {
  /** planlandi | suruyor | basarili | geri_alindi | basarisiz */
  status: string;
  time: string;
  message?: string;
  commit?: string | null;
}

export const LIVE_UPDATE_RECORD_LEGACY_KEYS: KeyTable = {
  durum: "status",
  mesaj: "message",
  zaman: "time",
};

/** Ham ayar değerini (eski ya da yeni alan adlı) kayda çevirir; bozuksa null. */
export function parseLiveUpdateRecord(raw: string | null | undefined): LiveUpdateRecord | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    return withNewKeys<LiveUpdateRecord>(v, LIVE_UPDATE_RECORD_LEGACY_KEYS);
  } catch {
    return null;
  }
}

/** `settings.version_status` (eski adı `surum_durumu`): eski alan adlı kayıtlar yeni adlara çevrilir. */
export const VERSION_SUMMARY_LEGACY_KEYS: KeyTable = {
  durum: "status",
  calisan: "running",
  hedef: "target",
  bekleme: "waiting",
  zaman: "time",
  notlar: "notes",
  notsuz: "withoutNotes",
};

export function parseVersionSummary(raw: string | null | undefined): VersionSummary | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    return withNewKeys<VersionSummary>(v, VERSION_SUMMARY_LEGACY_KEYS);
  } catch {
    return null;
  }
}
