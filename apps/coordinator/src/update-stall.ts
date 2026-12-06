// Yarıda kalan güncelleme: betik (live-update.ps1 / update.ps1) sonucunu yazamadan ölürse
// settings.guncelleme "suruyor"da asılı kalır (2026-10-10 02:15: güncellemenin ortasında uyku).
// TAKILMA_MS geçince "basarisiz" olarak düşer ve Direktör'e bildirim (sohbet + telefon) gider.
import { chatMessages, type Db, readSetting } from "@workspace/db";
import { recordUpdate } from "./pipeline/deploy";
import { pickText, uiLanguage } from "./ui-language";
import { UPDATE_RECORD_KEY, parseLiveUpdateRecord } from "@workspace/shared";

/** Kurulum + derleme + açılış + sağlık kontrolü birkaç dakikadır; bu süreyi aşan güncelleme takılmıştır. */
export const STALL_MS = 20 * 60_000;

const ONGOING = ["planlandi", "suruyor"];

/** Takılan güncellemeyi hata olarak düşürür; düşürdüyse bildirim metnini döner. */
export function dropStuckUpdate(db: Db, worker: string | null, now = Date.now()): string | null {
  const raw = readSetting(db, UPDATE_RECORD_KEY);
  if (!raw) return null;
  const record = parseLiveUpdateRecord(raw);
  if (!record) return null;
  const start = Date.parse(record.time ?? "");
  if (!ONGOING.includes(record.status ?? "") || !(now - start >= STALL_MS)) return null;
  const minutes = Math.round((now - start) / 60_000);
  const lang = uiLanguage(db);
  const version = worker ? worker.slice(0, 7) : null;
  const message = pickText(lang, {
    en:
      `Mensyn update was interrupted (${record.commit ?? "?"}): it did not finish within ${minutes} min; ` +
      `the computer may have gone to sleep or the script may have closed. ` +
      `The ${version ?? "previous"} version is running now; press Update to try again.`,
    tr:
      `Mensyn güncellemesi yarıda kaldı (${record.commit ?? "?"}): ${minutes} dk içinde bitmedi; ` +
      `bilgisayar uykuya geçmiş ya da betik kapanmış olabilir. ` +
      `Şu an ${version ?? "önceki"} sürümü çalışıyor; yeniden denemek için Güncelle.`,
  });
  recordUpdate(db, "basarisiz", message, record.commit ?? null);
  db.insert(chatMessages)
    .values({ role: "bildirim", status: "tamam", content: message, actions: [] })
    .run();
  return message;
}
