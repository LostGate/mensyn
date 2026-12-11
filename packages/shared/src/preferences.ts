// Direktör tercihleri (ayar ekranı yok: sohbetten konuşarak değişir). `settings.director_preferences`
// anahtarında JSON olarak durur; koordinatör her yanıtta bilir, sistem (bildirim, toplantı) uygular.
import { z } from "zod";
import { withNewKeys, type KeyTable } from "./legacy-keys";

export const NOTIFICATION_KINDS = [
  "onay",
  "soru",
  "engel",
  "teslim",
  "toplanti",
  "ilerleme",
  "hatirlatma",
  "kullanim",
  "ozet",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const preferencesSchema = z.object({
  /** "Bunu hatırla" notları: kalıcı, serbest metin. */
  notes: z.array(z.string().min(1).max(300)).max(50).default([]),
  /** Bildirim gönderilmeyen saatler (İstanbul), ör. "00:00-08:00". */
  quietHours: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/)
    .default("00:00-08:00"),
  /** Günlük toplantı saati. */
  meetingTime: time.default("09:00"),
  /** Haftalık özet günü (1 = pazartesi … 7 = pazar); 0 = haftalık yok. */
  weeklyDay: z.number().int().min(0).max(7).default(1),
  /** Günlük toplantı kapalı mı. */
  dailyMeeting: z.boolean().default(true),
  /** Koordinatörün yanıt uzunluğu. */
  style: z.enum(["kisa", "normal", "ayrintili"]).default("kisa"),
  /** TARS ayarları (0–100): mizah, dürüstlük (açık sözlülük), güven (özerklik). */
  humor: z.number().int().min(0).max(100).default(30),
  honesty: z.number().int().min(0).max(100).default(90),
  trust: z.number().int().min(0).max(100).default(60),
  /** Günlük özet + iş önerisi kartı (her gün, saatinde; makine kapalıysa açılınca bir kez). */
  dailySummary: z.boolean().default(true),
  dailySummaryTime: time.default("12:00"),
  /** Kapatılan bildirim türleri (sohbette yine görünür, telefona gitmez). */
  mutedNotifications: z.array(z.enum(NOTIFICATION_KINDS)).default([]),
});
export type Preferences = z.infer<typeof preferencesSchema>;

/** Eski (Türkçe) alan adlı kayıtlar okunurken yeni adlara çevrilir (alan 12). */
export const PREFERENCES_LEGACY_KEYS: KeyTable = {
  notlar: "notes",
  sessiz_saatler: "quietHours",
  toplanti_saati: "meetingTime",
  haftalik_gun: "weeklyDay",
  gunluk_toplanti: "dailyMeeting",
  uslup: "style",
  mizah: "humor",
  durustluk: "honesty",
  guven: "trust",
  gunluk_ozet: "dailySummary",
  gunluk_ozet_saati: "dailySummaryTime",
  kapali_bildirimler: "mutedNotifications",
};

export function parsePreferences(raw: string | null | undefined): Preferences {
  try {
    const parsed = preferencesSchema.safeParse(
      raw ? withNewKeys(JSON.parse(raw), PREFERENCES_LEGACY_KEYS) : {},
    );
    return parsed.success ? parsed.data : preferencesSchema.parse({});
  } catch {
    return preferencesSchema.parse({});
  }
}

/** "09:30" → [9, 30]. */
export function hourMinute(t: string): [number, number] {
  const [h, m] = t.split(":").map(Number);
  return [h ?? 0, m ?? 0];
}

/** Güven seviyesi bantları: düşük (her değişiklik sorulur), orta (varsayılan), yüksek. */
export const TRUST_LOW = 40;
export const TRUST_HIGH = 80;

export function trustBand(trust: number): "dusuk" | "orta" | "yuksek" {
  return trust < TRUST_LOW ? "dusuk" : trust >= TRUST_HIGH ? "yuksek" : "orta";
}

function humorText(v: number): string {
  if (v === 0) return "hiç espri yok, tamamen ciddi";
  if (v < 30) return "çok nadir, kuru bir espri";
  if (v < 60) return "arada hafif espri, samimi";
  if (v < 85) return "sık espri, rahat ve esprili dil";
  return "bol espri (TARS %100)";
}

function honestyText(v: number): string {
  if (v >= 95) return "lafı dolandırmadan, en sert gerçeği bile açıkça söyle";
  if (v >= 80) return "açık sözlü; kötüyü kötü diye söyle, gerekçesiyle";
  if (v >= 60) return "dürüst ama yumuşak; olumsuzu nazikçe söyle";
  return "diplomatik; olumsuzu dolaylı ve yapıcı söyle (yine de yalan yok)";
}

function trustText(v: number): string {
  const b = trustBand(v);
  if (b === "dusuk") return "düşük: işe başlamadan onay sor, her değişiklik izin kartına düşer";
  if (b === "yuksek")
    return "yüksek: küçük belirsizliklerde sormadan makul varsayımla ilerle, varsayımını söyle";
  return "orta: net işte ilerle, gerçek belirsizlikte sor";
}

/** Koordinatöre her turda verilen kısa tercih özeti. */
export function preferencesText(p: Preferences): string {
  const tone = { kisa: "kısa (≤3 madde)", normal: "normal", ayrintili: "ayrıntılı" }[p.style];
  const lines = [
    `Yanıt üslubu: ${tone}`,
    `Mizah %${p.humor}: ${humorText(p.humor)}`,
    `Dürüstlük %${p.honesty}: ${honestyText(p.honesty)}`,
    `Güven %${p.trust}: ${trustText(p.trust)}`,
    `Sessiz saatler: ${p.quietHours}`,
    `Toplantı: ${p.dailyMeeting ? `günlük ${p.meetingTime}` : "günlük kapalı"}${p.weeklyDay ? `, haftalık ${["", "pazartesi", "salı", "çarşamba", "perşembe", "cuma", "cumartesi", "pazar"][p.weeklyDay]}` : ""}`,
  ];
  if (p.mutedNotifications.length)
    lines.push(`Telefona gitmeyen bildirimler: ${p.mutedNotifications.join(", ")}`);
  if (p.notes.length) lines.push("Hatırlanacaklar:", ...p.notes.map((n, i) => `${i + 1}. ${n}`));
  return lines.join("\n");
}
