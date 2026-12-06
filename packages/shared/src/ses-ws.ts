// Sesli konuşma modu: ws://<host>:<WEB_PORT+1>/ses. Metin çerçeveleri JSON (alan `t`).
// İstemci konuşurken 16 kHz mono PCM16 ses parçalarını ikili çerçeve olarak yollar.
// Sunucu seslendirmeyi ikili çerçeve olarak yollar: ilk 4 bayt tur numarası (uint32 LE), ardından
// 24 kHz mono PCM16.

export const VOICE_WS_PATH = "/ses";
export const VOICE_ENTRY_SAMPLING = 16_000;
export const VOICE_EXIT_SAMPLING = 24_000;

export type VoiceStatus = "dinliyor" | "yaziya" | "dusunuyor" | "konusuyor";

export interface VoiceCredit {
  kullanilan: number;
  limit: number;
  sifirlanma: string | null;
  plan: string;
  guncellendi: string;
}

export type VoiceErrorType = "kredi" | "anahtar" | "ag" | "diger";

/** Sunucu → istemci */
export type VoiceServerMessage =
  /** Bağlanınca: ses anahtarı var mı, son bilinen kredi. */
  | { t: "hazir"; etkin: boolean; kredi: VoiceCredit | null }
  | { t: "durum"; durum: VoiceStatus }
  /** Konuşurken ara yazı (değişebilir). */
  | { t: "kismi"; metin: string }
  /** Kesinleşen söz (koordinatöre gönderildi). Boşsa bir şey duyulmadı. */
  | { t: "soz"; metin: string }
  /** Seslendirilen cümle (altyazı). */
  | { t: "cevap"; tur: number; metin: string }
  /** Bu tur için ses başlıyor / bitti. */
  | { t: "ses_bas"; tur: number }
  | { t: "ses_bitti"; tur: number }
  /**
   * Bu tur bir sesli bildirim (söz yok; koordinatörün çalışan/sistem cevabından kısa cümle). Ekrandaki
   * eski söz ve cevap temizlenir. `yenile`: sesi kapanma sayacını ve takip penceresini yeniler mi
   * (kullanıcının son sözünden uzun süre sonra yenilemez; mod bildirimlerle sonsuza dek açık kalmasın).
   */
  | { t: "bildirim"; tur: number; yenile: boolean }
  | { t: "kredi"; kredi: VoiceCredit }
  /** Mod kapansın: kapatma komutu ya da koordinatör konuşmayı bitirdi (son sesten sonra). */
  | { t: "kapat"; neden: "komut" | "bitti" }
  /**
   * Söz cevaplanmadı. `konusmaci`: konuşmacı doğrulanamadı (müzik, video, başka biri), söz
   * koordinatöre gitmedi. `sessiz`: koordinatör sözün kendine yönelik olmadığına karar verdi
   * ([[sesli-sessiz]]); seslendirilmedi.
   */
  | { t: "yoksayildi"; neden: "konusmaci"; benzerlik: number | null }
  | { t: "yoksayildi"; neden: "sessiz" }
  | { t: "hata"; tur: VoiceErrorType; mesaj: string };

/** İstemci → sunucu (ikili çerçeveler hariç). */
export type VoiceClientMessage =
  /**
   * Konuşma başladı: sunucu yazıya çevirme oturumunu açar. `pencere`: söz takip penceresinde başladı
   * (asistanın sesi çalarken, tur sürerken ya da son sesten/modun açılışından kısa süre sonra);
   * dışındaysa söz yalnız açıkça hitap ediyorsa cevaplanır. Yoksa içinde sayılır.
   */
  | { t: "basla"; pencere?: boolean }
  /** Konuşma bitti: yazıya çevrilip koordinatöre gönderilir. */
  | { t: "bitti" }
  /** Yanlış alarm (çok kısa ses): söz atılır. */
  | { t: "iptal" }
  /** Araya girme: seslendirme kesilir, koordinatör durdurulur. */
  | { t: "kes" }
  /** İstemcinin ölçtüğü gecikme: konuşma bitişi → ilk ses (ms). */
  | { t: "olcum"; ilkSesMs: number }
  /** Tanı modu: açıkken her sözün ham sesi ve metni sunucuda yerel olarak kaydedilir. */
  | { t: "tani"; acik: boolean }
  /** Konuşmacı doğrulama açık mı: açıksa her söz için `konusmaci` kararı beklenir. */
  | { t: "dogrulama"; acik: boolean }
  /** Son söz (bitti) için konuşmacı kararı: benzerlik yoksa söz çok kısaydı. */
  | { t: "konusmaci"; uygun: boolean; benzerlik: number | null };

const words = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** Araya girme için en az bu kadar sözcük duyulmalı (tek hece, öksürük, yankı kırıntısı sayılmaz). */
export const INTERRUPT_MIN_WORDS = 2;

/**
 * Hoparlörden mikrofona dönen kendi sesimiz mi? Duyulan sözcüklerin çoğu o an seslendirilen metinde
 * geçiyorsa yankı sayılır (kulaklıksız kullanımda araya girme sanılmasın).
 */
export function isEcho(heard: string, said: string, threshold = 0.6): boolean {
  const d = words(heard);
  if (d.length === 0) return true;
  const s = new Set(words(said));
  if (s.size === 0) return false;
  const common = d.filter((w) => s.has(w)).length;
  return common / d.length >= threshold;
}

/** Konuşma sürerken duyulan söz gerçek bir araya girme mi (yeterince uzun ve yankı değil)? */
export function isInterrupting(heard: string, said: string): boolean {
  return words(heard).length >= INTERRUPT_MIN_WORDS && !isEcho(heard, said);
}

/**
 * Sohbette gösterilecek asistan metni: sesli mod işaretleri ([[sesli-kapat]], [[sesli-sessiz]],
 * [[sesli-bildir: …]]) görünmez. Sunucu tamamlanan öğede siler; akış sürerken (`akiyor`) sondaki
 * yarım işaret de gizlenir, yoksa işaret harf harf görünüp kaybolurdu.
 */
export function voiceMarksHide(text: string, flowing = false): string {
  if (!text.includes("[")) return text;
  let s = text.replace(/\[\[sesli-(?:kapat|sessiz|bildir:[^\]]*)\]\]/g, "");
  if (flowing) {
    const i = s.lastIndexOf("[");
    const queue = i < 0 ? "" : s.slice(i > 0 && s[i - 1] === "[" ? i - 1 : i);
    if (
      queue &&
      !queue.includes("]") &&
      ("[[sesli-".startsWith(queue) || queue.startsWith("[[sesli-"))
    )
      s = s.slice(0, s.length - queue.length);
  }
  return s === text ? text : s.trimEnd();
}
