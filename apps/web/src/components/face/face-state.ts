// Ajan yüzünün durumu (saf): terminal rozeti → yüz hâli, durum aileleri ve etiketleri (tek kaynak).
// Sistem: renk = iş ailesi, başın sol üstündeki rozet simgesi = ne yaptığı, gözler = nasıl yaptığı
// (onaylı örnek: veri\gecici\durum-gosterge\durumlar.md). "bitti" kalıcı bir durum değil, işten boşa
// geçişte kısa süre gösterilir (useAjanYuzu zamanlar).
import { faceText } from "@/lib/strings-extra";
import type { BadgeType } from "@/lib/terminal-badge";

export type FaceStatus =
  | "bosta"
  | "dusunuyor"
  | "okuyor"
  | "web"
  | "duzenliyor"
  | "komut"
  | "test"
  | "belge"
  | "render"
  | "gorsel"
  | "mesaj"
  | "yardimci"
  | "waiting"
  | "onay"
  | "cevap"
  | "hata"
  | "yenileniyor"
  | "bitti"
  | "uyku";

/** Ortak ritim: simge döngüleri bunun katları (0,6 s vuruş, 2,4 s tam döngü). */
export const BEAT = 0.6;
export const LOOP = BEAT * 4;

/**
 * Renk aileleri (globals.css paleti; kartlar iki temada da koyu). `hex` yüz motoru (canvas) için,
 * `css` başlık etiketi, nokta ve üst ışık için; ikisi aynı renk.
 */
export const AILE = {
  // Boşta: #898781 (eski #7c7a73 açık temadaki kart zemininde 4,05:1 kalıyordu; bu 4,84:1).
  bosta: { hex: "#898781", css: "var(--terminal-bosta)" },
  dusunce: { hex: "#ae91e0", css: "var(--terminal-dusunuyor)" },
  bilgi: { hex: "#66a7e3", css: "var(--terminal-arastiriyor)" },
  uretim: { hex: "#da7250", css: "var(--terminal-calisiyor)" },
  gorsel: { hex: "#e388a6", css: "var(--terminal-gorsel)" },
  bekleme: { hex: "#66beb3", css: "var(--terminal-bekliyor)" },
  onay: { hex: "#e3a53b", css: "var(--terminal-onay)" },
  hata: { hex: "#e97468", css: "var(--terminal-hata)" },
  bitti: { hex: "#84b35a", css: "var(--terminal-bitti)" },
  sistem: { hex: "#c2c0b6", css: "var(--terminal-soft)" },
} as const;

export type Aile = keyof typeof AILE;

/**
 * Her durumun ailesi ve başlıktaki kısa etiketi. Etiket dile göre değişir: erişimde okunur
 * (modül yüklenirken değil), metinler `lib/metinler-ek.ts` `yuzMetin.durum`da.
 */
const FAMILY_BY_STATUS: Record<FaceStatus, Aile> = {
  bosta: "bosta",
  dusunuyor: "dusunce",
  okuyor: "bilgi",
  web: "bilgi",
  duzenliyor: "uretim",
  komut: "uretim",
  test: "uretim",
  belge: "uretim",
  render: "gorsel",
  gorsel: "gorsel",
  mesaj: "uretim",
  yardimci: "bekleme",
  // Tur bitti, iş sürüyor (ağır iş, arka plan, açık görev): yardımcı beklemesiyle aynı aile.
  waiting: "bekleme",
  onay: "onay",
  // Düz metinle soru sorup turu bitirdi (coordinator team/awaiting-answer.ts); onayla aynı aile.
  cevap: "onay",
  hata: "hata",
  yenileniyor: "sistem",
  bitti: "bitti",
  uyku: "bosta",
};
export const STATUS = Object.fromEntries(
  (Object.keys(FAMILY_BY_STATUS) as FaceStatus[]).map((k) => [
    k,
    {
      aile: FAMILY_BY_STATUS[k],
      get etiket() {
        return faceText.durum[k];
      },
    },
  ]),
) as Record<FaceStatus, { aile: Aile; etiket: string }>;

/**
 * Gövdenin de durum rengine büründüğü aileler. Ötekilerde (boşta, üretim, sistem, bitti) karakter
 * kendi turuncusunda kalır; üretim ailesinin rengi zaten turuncu.
 */
const BODY_COLORED: ReadonlySet<Aile> = new Set([
  "dusunce",
  "bilgi",
  "gorsel",
  "bekleme",
  "onay",
  "hata",
]);
export const bodyColored = (d: FaceStatus): boolean =>
  d !== "uyku" && BODY_COLORED.has(STATUS[d].aile);

/** Üst kenarda ışık gezmeyen (iş sürmeyen) durumlar; onayda sabit çizgi. */
export const CALM: ReadonlySet<FaceStatus> = new Set([
  "bosta",
  "waiting",
  "hata",
  "bitti",
  "onay",
  "cevap",
  "uyku",
]);

/** İşten boşa geçince "bitti" yüzünün kalma süresi. */
export const DONE_MS = 3500;

export function faceStatus(badge: BadgeType, disconnected: boolean): FaceStatus {
  if (badge === "kapali") return disconnected ? "hata" : "uyku";
  return badge;
}

/**
 * Yüz bekletilsin mi (çizim durur): başka kart büyütülmüşken ya da sesli mod perdesi kartları
 * örterken. Perde yalnız telefonda açılır; masaüstünde sesli mod sohbet sütununda kart olarak durur,
 * ekip kartları görünür kalır ve yüzler sürer.
 */
export function faceIdle(p: {
  voiceOpen: boolean;
  mobile: boolean;
  growing: string | null;
  id: string;
}): boolean {
  return (p.voiceOpen && p.mobile) || (p.growing !== null && p.growing !== p.id);
}

/** İş sürerken gösterilen durumlar (bunlardan boşa düşülünce önce "bitti"). */
const WORKING_STATES: ReadonlySet<FaceStatus> = new Set([
  "dusunuyor",
  "okuyor",
  "web",
  "duzenliyor",
  "komut",
  "test",
  "belge",
  "render",
  "gorsel",
  "mesaj",
  "yardimci",
]);

/** Önceki ve yeni hâle göre gösterilecek hâl: iş bitip boşa düşünce önce "bitti". */
export function transition(previous: FaceStatus, newValue: FaceStatus): FaceStatus {
  return WORKING_STATES.has(previous) && newValue === "bosta" ? "bitti" : newValue;
}
