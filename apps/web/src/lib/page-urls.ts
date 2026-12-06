// Sadeleştirilmiş gezinmenin adresleri (2026-10-30): üç sayfa (Sohbet, Toplantı, Dosyalar) ve sekmeleri.
// Eski sayfalar (Onaylar, Durum, Teslimler, Referanslar) kalktı; yer imleri ve bildirim bağlantıları
// kırılmasın diye eski adres buradaki eşlemeyle yeni yerine yönlendirilir.

export type FileTab = "teslimler" | "referanslar";
/**
 * Gündem sayfasının (`/toplanti`) adres değerleri. Sayfa iki görünümlüdür (Bugün | Geçmiş); eski dört
 * sekmenin adresleri (2026-11-24 öncesi yer imleri ve bildirim bağlantıları) geçerli kalır:
 * bekleyenler ve ozet → Bugün; kararlar, guncellemeler, ozetler, kapananlar → Geçmiş'in ilgili türü.
 */
export type MeetingTab =
  "bekleyenler" | "ozet" | "kararlar" | "guncellemeler" | "ozetler" | "kapananlar";
export type AgendaView = "bugun" | "gecmis";
export type HistoryType = "ozetler" | "kararlar" | "guncellemeler" | "kapananlar";

export function fileTab(v: string | undefined): FileTab {
  return v === "referanslar" ? "referanslar" : "teslimler";
}

export function meetingTab(v: string | undefined): MeetingTab {
  return v === "kararlar" ||
    v === "ozet" ||
    v === "guncellemeler" ||
    v === "ozetler" ||
    v === "kapananlar"
    ? v
    : "bekleyenler";
}

/** Sekme değeri hangi görünüme düşer; Geçmiş'te hangi tür seçili. */
export function agendaView(
  tab: MeetingTab,
): { gorunum: "bugun" } | { gorunum: "gecmis"; tur: HistoryType } {
  return tab === "bekleyenler" || tab === "ozet"
    ? { gorunum: "bugun" }
    : { gorunum: "gecmis", tur: tab };
}

type Parameters = Record<string, string | string[] | undefined>;

/** Boş olmayan ilk değer (Next arama parametresi dizi de gelebilir). */
function single(p: Parameters, name: string): string | undefined {
  const v = p[name];
  const s = Array.isArray(v) ? v[0] : v;
  return s ? s : undefined;
}

function address(path: string, q: Record<string, string | undefined>): string {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) s.set(k, v);
  const text = s.toString();
  return text ? `${path}?${text}` : path;
}

export function filesAddress(
  tab: FileTab,
  q: { dosya?: string; proje?: string; alan?: string } = {},
): string {
  return address("/dosyalar", {
    sekme: tab === "teslimler" ? undefined : tab,
    ...q,
  });
}

export function meetingAddress(
  q: { sekme?: MeetingTab; kart?: string | number } = {},
): string {
  return address("/toplanti", {
    sekme: q.sekme === "bekleyenler" ? undefined : q.sekme,
    kart: q.kart === undefined ? undefined : String(q.kart),
  });
}

/** Kaldırılan sayfanın adresi → yeni yeri (parametreler taşınır). */
export const oldAddress = {
  onaylar: (p: Parameters) => {
    const card = single(p, "kart");
    return card ? meetingAddress({ kart: card }) : meetingAddress({ sekme: "kararlar" });
  },
  teslimler: (p: Parameters) =>
    filesAddress("teslimler", { dosya: single(p, "dosya"), proje: single(p, "proje") }),
  referanslar: (p: Parameters) => filesAddress("referanslar", { alan: single(p, "alan") }),
  /** Durum'un canlı bölümleri Sohbet'te (ekip, kuyruk özeti); seçili proje korunur. */
  durum: (p: Parameters) => address("/", { proje: single(p, "proje") }),
};
