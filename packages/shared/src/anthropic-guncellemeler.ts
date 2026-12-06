// Anthropic güncellemeleri (2026-11-19): koordinatör günde bir kez herkese açık kaynaklara bakar (Claude
// Code CHANGELOG, Claude Platform ve Claude uygulamaları sürüm notları, Anthropic haberleri). Yeni bir şey
// varsa kısa açıklama + "bizde neyi daha iyi yaparız" önerisiyle kayıt yazar; yoksa hiçbir şey eklemez.
// Kayıtlar kendiliğinden hiçbir şeyi değiştirmez; yalnız "Uygulayalım mı?" ile koordinatöre iş isteği gider.
// Dosya: <veri>/anthropic-guncellemeler.json (DB klasörü). Tek yazar: koordinatör; okuyucu: web.

export const UPDATE_FILE = "anthropic-guncellemeler.json";
/** Dosyada tutulan en çok kayıt (en yeniler). */
export const UPDATE_RECORD_LIMIT = 200;

export type UpdateSource = "claude-code" | "platform" | "uygulamalar" | "haberler";

export const UPDATE_SOURCE_LABEL: Record<UpdateSource, string> = {
  "claude-code": "Claude Code",
  platform: "API ve SDK",
  uygulamalar: "Claude uygulamaları",
  haberler: "Anthropic duyurusu",
};

export interface UpdateSuggestion {
  /** Hangi özellik / değişiklik kullanılır. */
  ozellik: string;
  /** Workspace'te ya da ekip düzeninde nereye. */
  nerede: string;
  /** Ne kazandırır. */
  kazanc: string;
}

export interface UpdateRecord {
  id: string;
  /** Yeniliğin yayın günü (YYYY-MM-DD). */
  tarih: string;
  kaynak: UpdateSource;
  baslik: string;
  /** "Şu yenilikler geldi": 1–3 cümle. */
  ozet: string;
  /** Bize doğrudan katkısı yoksa null. */
  oneri: UpdateSuggestion | null;
  /** Birincil kaynak bağlantısı. */
  baglanti: string;
  /** Aynı yenilik başka kaynaklardan da geldiyse (birleştirilen kartlar) onların bağlantıları. */
  ekKaynaklar?: { kaynak: UpdateSource; baglanti: string }[];
  /** Modelin verdiği kısa konu anahtarı (tekilleştirme için, ör. "claude-fable-5-2"). */
  konu?: string;
  /** Kayda giren ham öğeler (ör. ["claude-code:2.1.327"]). */
  ogeler: string[];
  /** Kaydın yazıldığı an (ISO). */
  eklendi: string;
}

export interface UpdateStatus {
  /** Son deneme (ISO). */
  sonKontrol?: string;
  /** Son başarılı tur (ISO); günlük aralık buna göre. */
  sonBasarili?: string;
  /** Görülen ham öğe kimlikleri (aynı yenilik iki kez kayda girmez). */
  gorulen: string[];
  /** Ulaşılamayan kaynaklar (son tur). */
  hatalar?: Partial<Record<UpdateSource, string>>;
}

export interface UpdateFile {
  kayitlar: UpdateRecord[];
  durum: UpdateStatus;
}

export function emptyUpdateFile(): UpdateFile {
  return { kayitlar: [], durum: { gorulen: [] } };
}

/**
 * Workspace arayüzünün gerçek Türkçe sayfa ve sekme adları (metinler.ts; web testi eşleşmeyi denetler).
 * Model önerisinde "nerede" bu adlarla yazılır.
 */
export const WORKSPACE_PAGES: { ad: string; ne: string; sekmeler?: string[] }[] = [
  {
    ad: "Sohbet",
    ne: "ana ekran: solda koordinatörle sohbet (iş verme, sesli mod), sağda ekibin canlı Claude Code terminalleri (6 çalışan, ızgara)",
  },
  {
    ad: "Gündem",
    ne: "odak, sizi bekleyen sorular/izinler/onay kartları ve günün özeti (Bugün); eski özetler, kararlar ve Anthropic güncellemeleri (Geçmiş)",
    sekmeler: ["Bugün", "Geçmiş"],
  },
  { ad: "Yapılacaklar", ne: "iş listesi ve kuyruk" },
  { ad: "Dosyalar", ne: "teslim dosyaları ve referanslar", sekmeler: ["Teslimler", "Referanslar"] },
  { ad: "Kullanım", ne: "Claude kota ve token kullanımı" },
  { ad: "Tüm projeler", ne: "proje listesi; her projenin kendi sayfası" },
];

/** Öneri metninde kalan İngilizce arayüz adı → Türkçe karşılığı (yalnız sekme/sayfa/bölüm sözcüğünden önce). */
export const ENGLISH_PAGE_NAMES: Record<string, string> = {
  meeting: "Gündem",
  meetings: "Gündem",
  "daily summary": "Günlük özet",
  "daily digest": "Günlük özet",
  pending: "Bekleyenler",
  decisions: "Kararlar",
  approvals: "Kararlar",
  updates: "Güncellemeler",
  chat: "Sohbet",
  todos: "Yapılacaklar",
  "to-do": "Yapılacaklar",
  tasks: "Yapılacaklar",
  files: "Dosyalar",
  deliveries: "Teslimler",
  references: "Referanslar",
  usage: "Kullanım",
  home: "Sohbet",
  projects: "Tüm projeler",
};

// "Uygulayalım mı?" (2026-11-19): kullanıcı bir öneriyi onaylayınca genel koordinatörün sohbetine iş isteği
// gider; hangi kaydın istendiği ana dosyanın yanında ayrı dosyada tutulur (ana dosyanın tek yazarı
// koordinatör kalır). Aynı öneri iki kez gönderilmez. Düğme işi kendisi yapmaz, işi koordinatör yürütür.
export const UPDATE_REQUEST_FILE = "anthropic-guncellemeler-istekler.json";

/** Kayıt kimliği → istendiği an (ISO). */
export type UpdateRequests = Record<string, string>;

/** Koordinatöre giden iş isteği metni. */
export function updateRequestText(
  k: Pick<UpdateRecord, "baslik" | "oneri" | "baglanti">,
): string {
  const lines = ["[workspace] Güncelleme önerisi uygulansın:", k.baslik];
  if (k.oneri) {
    lines.push(
      `Öneri: ${k.oneri.ozellik}`,
      `Nerede: ${k.oneri.nerede}`,
      `Kazanç: ${k.oneri.kazanc}`,
    );
  }
  lines.push(`Kaynak: ${k.baglanti}`);
  return lines.join("\n");
}
