// Gündem komuta merkezi (2026-12-03, #129): sunucunun derlediği ve istemcinin çizdiği veri. Bu dosya
// sunucu modülü içe aktarmaz; istemci bileşenleri türleri buradan alır. Her satır gerçek bir kayda
// dayanır: bekleyen (soru/izin/onay kartı), iş defteri işi ya da yol haritası kaydı.
import type { MeetingPending } from "@workspace/db";

export type IncomingType = "onay" | "soru" | "izin" | "karar" | "sonuc" | "takildi";

export interface IncomingProject {
  slug: string;
  ad: string;
  /** Proje vurgu rengi adı (blue, green …). */
  renk: string;
}

/** Gelen kutusu satırının kaynağı: eylemler bununla yapılır. */
export type IncomingSource =
  | { tip: "bekleyen" }
  | { tip: "kart"; id: string; no: number; eylem: string }
  | { tip: "yol"; id: string }
  | { tip: "is"; no: number };

/** Onay kartının önizleme ögesi (görsel ya da video; kaynak önizleme API'sinden). */
export interface CardMedia {
  src: string;
  tur: "gorsel" | "video";
}

/**
 * Onay kartının istemciye giden hâli (gelen kutusu öğesi ve ayrıntı paneli). Görseller sunucuda
 * doğrulanmış önizleme adresleridir; dosya yolu istemciye gitmez.
 */
export interface ApprovalCardView {
  id: string;
  no: number;
  title: string;
  summary: string;
  project: string | null;
  createdAt: string;
  status: string;
  action: string;
  risk: number;
  role: string | null;
  branch: string | null;
  commit: string | null;
  rationale: string | null;
  alternatives: string[];
  technical: string | null;
  corrections: string[];
  publishCommand: string | null;
  result: string | null;
  note: string | null;
  /** Ana önizleme + ek görseller (sırayla). */
  gorseller: CardMedia[];
  /** Değişiklikten önceki hâl (önce/sonra). */
  once: CardMedia | null;
  /** Önizleme bir adresse (http…). */
  adres: string | null;
  /** Önizleme görsel/video değil ya da sunulamıyorsa yolu (bilgi olarak). */
  previewPath: string | null;
  /** Dalın ana dala göre değişikliği; dal/depo yoksa null. */
  degisiklik: { dosya: number; ekleme: number; silme: number } | null;
}

export interface IncomingItem {
  /** Kararlı anahtar; konu defterinde `gelen:<anahtar>` kimliğiyle ertelenir/kapatılır. */
  anahtar: string;
  tur: IncomingType;
  /** Sekme: kararı bekleyenler (karar) ya da bilgi (biten sonuç). */
  grup: "karar" | "bilgi";
  proje: IncomingProject | null;
  /** Çalışan rolü (yüz avatarı); yoksa proje harfi çizilir. */
  kim: { rol: string; ad: string } | null;
  baslik: string;
  /** İkincil satırın parçaları (" · " ile birleşir). */
  alt: string[];
  zaman: string;
  kaynak: IncomingSource;
  /** Cevaplama gövdesi (soru, anket, izin); mevcut akışlar aynen. */
  bekleyen?: MeetingPending;
  /** Kaynak kaydı kapatılmadan yalnız gelen kutusundan kaldırılabilir mi. */
  kapatilabilir: boolean;
  /** Onay kartı öğesinde kartın tamamı (açıklama, görseller, dal; ayrıntı paneli bununla çizilir). */
  kart?: ApprovalCardView;
}

export type ProjectStatus = "takildi" | "karar" | "yolunda" | "baslamadi" | "yok";

export interface ProjectRow {
  slug: string;
  ad: string;
  renk: string;
  /** Yol haritası var mı. */
  harita: boolean;
  /** 0..1; haritası yoksa null. */
  oran: number | null;
  kapanan: number;
  toplam: number;
  asama: { sira: number; ad: string; sayi: number } | null;
  durum: ProjectStatus;
  /** Durumun kaynağı (takılan engel ya da bekleyen karar metni). */
  durumMetni: string | null;
  ekip: { rol: string; ad: string; durum: MemberStatus }[];
  sonHareket: string | null;
}

/** bekliyor: sizi bekliyor (soru/izin/onay); waiting: tur bitti, işi sürüyor (ağır iş, açık görev). */
export type MemberStatus = "calisiyor" | "bekliyor" | "waiting" | "bosta" | "hata";

export interface ChartSeries {
  slug: string;
  ad: string;
  renk: string;
  /** Günlük ilerleme (0..1), en eski önce; son değer bugün. */
  degerler: number[];
  toplam: number;
  asamaSayisi: number;
  suAnki: { sira: number; ad: string } | null;
  /** Aşama geçişleri: gün sırası (degerler dizisindeki yer). */
  gecisler: { gun: number; asama: string; tur: "basladi" | "bitti" }[];
}

export interface Chart {
  /** Son değerin günü (YYYY-MM-DD, İstanbul). */
  bugun: string;
  seriler: ChartSeries[];
}

export interface TimelineInterval {
  bas: number;
  bit: number;
  tur: "calisti" | "bekledi" | "hata";
}

export interface TimelineRow {
  rol: string;
  ad: string;
  araliklar: TimelineInterval[];
}

export interface Timeline {
  /** Eksen başı ve sonu (ms). */
  bas: number;
  bit: number;
  simdi: number;
  satirlar: TimelineRow[];
}

export interface CommandCenterData {
  gelen: IncomingItem[];
  projeler: ProjectRow[];
  grafik: Chart;
  cizelge: Timeline;
  plan: { oturum: number | null; hafta: number | null };
}
