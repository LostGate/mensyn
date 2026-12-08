// Sohbet (ana ekran): Direktör ile Koordinatör arasındaki tek, kalıcı konuşma.
import type { TaskCommandKind } from "./constants";
import type { KeyTable } from "./legacy-keys";

export const CHAT_ROLES = ["direktor", "koordinator", "bildirim"] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

/**
 * direktor: bekliyor → islendi. koordinator: yaziyor → tamam | hata | durduruldu.
 * bildirim: tamam.
 */
export const CHAT_STATUSES = [
  "bekliyor",
  "islendi",
  "yaziyor",
  "tamam",
  "hata",
  "durduruldu",
] as const;
export type ChatStatus = (typeof CHAT_STATUSES)[number];

/** Mesaja bağlı kartlar ve izler. Geri alınamaz kararlar (onay, iptal) yalnızca kartla verilir. */
export type ChatAction =
  | { kind: "gorev"; taskId: string }
  | { kind: "onay"; approvalId: string }
  | { kind: "soru"; questionId: string }
  | { kind: "komut"; taskId: string; command: TaskCommandKind }
  | { kind: "iptal_onayi"; taskId: string }
  | { kind: "dosyalar"; taskId: string }
  | { kind: "iz"; text: string }
  /** Direktör mesajının eki (veri/yuklemeler içinde göreli yol). */
  | { kind: "ek"; name: string; path: string; size: number; mime: string }
  /** Yazılı toplantı raporu (günlük, haftalık, anlık). */
  | { kind: "toplanti"; meetingId: string }
  /** Koordinatörün riskli bir adımı için Direktör izni (Claude Code izin sorusu gibi). */
  | { kind: "izin"; id: string; action: string; detail: string }
  /** Workspace dışındaki yerel uygulamanın bildirimi (gelen kutusu; ör. Video Studio uygulaması). */
  | { kind: "dis"; source: string };

/** Kalıcı `chat_messages.actions` JSON'undaki eski alan adları (alan 12); okurken withNewKeys ile çevrilir. */
export const CHAT_ACTION_LEGACY_KEYS: KeyTable = {
  tur: "kind",
  komut: "command",
  metin: "text",
  ad: "name",
  yol: "path",
  boyut: "size",
  eylem: "action",
  ayrinti: "detail",
  kaynak: "source",
};

/** İzin kartının durumu `settings` tablosunda: anahtar = önek + kimlik. */

/** Arayüzdeki "Güncelle" düğmesi: web isteği bu ayara yazar, koordinatör alıp siler. */
/** Koordinatörün yazdığı sürüm durumu (SurumOzeti, JSON). */

/**
 * Çalışan sürüm ile main arasındaki durum. hazir: main daha yeni ve yeniden başlatma gerekiyor;
 * istendi: Güncelle'ye basıldı, uygun an bekleniyor (bekleme = neden); uygulaniyor: derleniyor ya da
 * servisler değiştiriliyor; basarisiz: bu hedef için son deneme olmadı (eski sürüm çalışıyor).
 */
export interface VersionSummary {
  status: "guncel" | "hazir" | "istendi" | "uygulaniyor" | "basarisiz";
  running: string | null;
  target: string | null;
  waiting: string | null;
  time: string;
  /**
   * Güncellenince gelecek değişikliklerin Türkçe notları (yeniden eskiye; commit gövdesindeki
   * "Surum-notu:" satırları). Durum "guncel" değilken dolu; eski koordinatörde hiç yok.
   */
  notes?: string[];
  /** Aynı aralıkta notu olmayan commit sayısı. */
  withoutNotes?: number;
  /**
   * Sürüm klasörü düzeni (kullanıcı kurulumu, Mensyn Aşama 3): etiket adları (ör. "v0.5.0"). Yoksa
   * geliştirici kurulumu; running/target commit'tir.
   */
  release?: { running: string | null; target: string | null; previous: string | null };
  /**
   * Kurulum tipi (Mensyn): user = sürüm klasörü düzeni (çekirdek kilitli), developer = git checkout,
   * maintainer = geliştirici + sürüm imza anahtarı (ana depo). core yalnız user'da: etkin sürüm etiketle
   * aynı mı (clean), dosyası değişmiş mi (modified), imzası doğrulanamadı mı (unsigned).
   */
  install?: {
    kind: "user" | "developer" | "maintainer";
    core?: {
      state: "clean" | "modified" | "unsigned" | "none";
      changed: string[];
      checkedAt: string;
      restoring: boolean;
      signer?: string | null;
    } | null;
  };
}
export const CHAT_PERMISSION_STATES = ["bekliyor", "izin", "ret", "zaman_asimi"] as const;
export type ChatPermissionState = (typeof CHAT_PERMISSION_STATES)[number];
