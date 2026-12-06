// Toplantı sayfası bildirimi (telefon, Web Push): kullanıcıyı bekleyen yeni bir şey (çalışanın sorusu,
// soru kartı, takılı izin istemi, koordinatörün sorusu/izni) BEKLEME_MS boyunca sürünce sohbet
// bildirimi satırı yazılır; push döngüsü (push.ts) onu abone cihazlara gönderir ve tıklanınca
// /toplanti açılır. Onay kartları zaten kendi bildirimini atar (cli/onay.ts), burada sayılmaz.
// Kısa süreli istem (kullanıcı terminalde hemen cevapladı) bildirilmez; koordinatör yeniden başlayınca o
// an bekleyenler yalnız görülür (aynı bekleyen iki kez bildirilmesin).
import { chatMessages, meetingPending, type Db, type MeetingPending } from "@workspace/db";

/** Bekleyen bu kadar sürünce bildirilir. */
export const WAITING_MS = 20_000;
export const NOTIFICATION_PREFIX = "Waiting for you";

export function notificationText(b: MeetingPending): string {
  return `${NOTIFICATION_PREFIX}: ${b.sender.name}\n${b.summary}`;
}

export class PendingNotifier {
  private readonly gorulen = new Set<string>();
  private ilk = true;

  /** Saf adım: bildirilecek bekleyenler (gorulen yerinde güncellenir). */
  selection(list: MeetingPending[], now: number): MeetingPending[] {
    const candidates = list.filter((b) => b.kind !== "onay-karti");
    const currentKeys = new Set(candidates.map((b) => b.anahtar));
    for (const a of [...this.gorulen]) if (!currentKeys.has(a)) this.gorulen.delete(a);
    if (this.ilk) {
      this.ilk = false;
      for (const b of candidates) this.gorulen.add(b.anahtar);
      return [];
    }
    const fresh = candidates.filter(
      (b) => !this.gorulen.has(b.anahtar) && now - Date.parse(b.time) >= WAITING_MS,
    );
    for (const b of fresh) this.gorulen.add(b.anahtar);
    return fresh;
  }

  /** Veritabanından okuyup yeni bekleyenler için bildirim satırı yazar; yazılan sayı. */
  tick(db: Db, now = Date.now()): number {
    const fresh = this.selection(meetingPending(db), now);
    for (const b of fresh)
      db.insert(chatMessages)
        .values({ role: "bildirim", status: "tamam", content: notificationText(b), actions: [] })
        .run();
    return fresh.length;
  }
}
