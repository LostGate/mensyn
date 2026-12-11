// Toplantı > Güncellemeler verisi: koordinatörün yazdığı <veri>/anthropic-guncellemeler.json (yalnız okunur)
// ve yanındaki istek dosyası (web yazar: hangi öneri koordinatöre iş olarak gönderildi).
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataPlaceResolve } from "@workspace/shared/yerlesim";
import {
  storedRead,
  storedWrite,
  UPDATES_FILE_KEYS,
  UPDATE_REQUESTS_KEYS,
  UPDATE_FILE,
  UPDATE_REQUEST_FILE,
  emptyUpdateFile,
  type UpdateFile,
  type UpdateRequests,
} from "@workspace/shared";

export function updateFilePath(dbPath = process.env.DB_PATH): string | null {
  return dbPath ? dataPlaceResolve(dirname(dbPath), UPDATE_FILE) : null;
}

export function requestFilePath(dbPath = process.env.DB_PATH): string | null {
  return dbPath ? dataPlaceResolve(dirname(dbPath), UPDATE_REQUEST_FILE) : null;
}

/** Dosya yoksa ya da bozuksa boş liste (ilk kontrol henüz yapılmadı). */
export function readUpdates(path = updateFilePath()): UpdateFile {
  if (!path) return emptyUpdateFile();
  try {
    const d = storedRead<Partial<UpdateFile>>(
      JSON.parse(readFileSync(path, "utf8")),
      UPDATES_FILE_KEYS,
    );
    const records = (Array.isArray(d.kayitlar) ? d.kayitlar : [])
      .filter((k) => k && typeof k.baslik === "string" && typeof k.tarih === "string")
      .sort((a, b) => b.tarih.localeCompare(a.tarih) || b.eklendi.localeCompare(a.eklendi));
    return { kayitlar: records, durum: { ...d.durum, gorulen: [] } };
  } catch {
    return emptyUpdateFile();
  }
}

/** İstenen öneriler (kimlik → an). Dosya yoksa ya da bozuksa boş. */
export function readRequests(path = requestFilePath()): UpdateRequests {
  if (!path) return {};
  try {
    const d = storedRead<{ istenen?: unknown }>(
      JSON.parse(readFileSync(path, "utf8")),
      UPDATE_REQUESTS_KEYS,
    );
    const out: UpdateRequests = {};
    if (d.istenen && typeof d.istenen === "object")
      for (const [id, an] of Object.entries(d.istenen)) if (typeof an === "string") out[id] = an;
    return out;
  } catch {
    return {};
  }
}

/** İsteği kalıcı yazar (geçici dosya + yeniden adlandırma: yarım dosya kalmaz). */
export function saveRequest(id: string, an: string, path = requestFilePath()): UpdateRequests {
  if (!path) throw new Error("DB_PATH is not set");
  const requested = { ...readRequests(path), [id]: an };
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(
    temporary, // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
    JSON.stringify(storedWrite({ istenen: requested }, UPDATE_REQUESTS_KEYS), null, 2),
    "utf8",
  );
  renameSync(temporary, path);
  return requested;
}
