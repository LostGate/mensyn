// Sistem genelinde kullanılan sabitler. Değerler PLAN.md bölüm 3, 5 ve 9.3 ile birebir aynıdır;
// arayüz bu değerleri doğrudan göstermez, metinler apps/web/src/lib/strings.ts'ten gelir.
import { activeSetup } from "./kurulum";

export const TASK_STATUSES = [
  "talep",
  "netlestirme",
  "planlama",
  "plan_onayi",
  "kuyruk",
  "yurutme",
  "kalite_kontrol",
  "teslim",
  "karar",
  "kapandi",
  // ek durumlar
  "duraklatildi",
  "engellendi",
  "kota_bekliyor",
  "iptal",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Görevin bittiği (bir daha ilerlemeyeceği) durumlar. */
export const TERMINAL_TASK_STATUSES = ["kapandi", "iptal"] as const satisfies readonly TaskStatus[];

/** Kuyrukta iş var sayılan durumlar (uyku engelleme için, PLAN 9.8). */
export const ACTIVE_TASK_STATUSES = [
  "kuyruk",
  "yurutme",
  "kalite_kontrol",
] as const satisfies readonly TaskStatus[];

/** Direktör müdahaleleri (PLAN 8 ekran 3 ve 9.4): Duraklat, Devam, Yönlendir, İptal, Yeniden dene. */
export const TASK_COMMAND_KINDS = [
  "duraklat",
  "devam",
  "yonlendir",
  "iptal",
  "yeniden_dene",
  /** Birleştirilmiş işi ana dalda geri alır (git revert; geçmiş silinmez). */
  "geri_al",
  /** Direktör boyutu elle değiştirir (metin: kucuk | orta | buyuk); yürütmeden önce geçerli. */
  "boyut",
  /** Teslim sonrası geri bildirim (metin zorunlu): karar bekleyen teslim revizeye döner,
   *  birleştirilmiş iş aynı görevde yeniden açılır. */
  "revize",
] as const;
export type TaskCommandKind = (typeof TASK_COMMAND_KINDS)[number];

export const TASK_SIZES = ["kucuk", "orta", "buyuk"] as const;
export type TaskSize = (typeof TASK_SIZES)[number];

/**
 * Hızlı yola alınmama / hızlı yoldan çıkma nedeni kodları.
 * `tasks.fast_path_exit_reason` alanına "<kod>: <ayrıntı>" biçiminde yazılır.
 */
export const FAST_PATH_REASONS = [
  "boyut",
  "dosya_sayisi",
  "korumali",
  "dis_etki",
  "paket",
  "satir",
  "ikili",
  /** Diff denetlenemedi (git hatası vb.): şüphede normal yol. */
  "denetim",
] as const;
export type FastPathReason = (typeof FAST_PATH_REASONS)[number];

export const ROLE_CODES = [
  "director",
  "coordinator",
  "software_engineer",
  "research_analyst",
  "qa_engineer",
  "electronics_engineer",
  "mechanical_engineer",
  "creative_designer",
  "document_manager",
  "operations_assistant",
] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

export interface RoleDefinition {
  code: RoleCode;
  /** Arayüzde görünen ad (Türkçe). */
  displayName: string;
  /** Hangi aşamada devreye girer; null = ajan değil (Direktör). */
  phase: number | null;
  /** Aşama 1'de aktif mi (seed için). */
  activeInPhase1: boolean;
}

export const ROLES: readonly RoleDefinition[] = [
  {
    code: "director",
    // Kullanıcının unvanı kurulumdan (yoksa "Direktör"); erişildiği anda okunur.
    get displayName() {
      return activeSetup().kullanici.unvan || "Direktör";
    },
    phase: null,
    activeInPhase1: false,
  },
  { code: "coordinator", displayName: "Operasyon Koordinatörü", phase: 1, activeInPhase1: true },
  { code: "software_engineer", displayName: "Yazılım Mühendisi", phase: 1, activeInPhase1: true },
  { code: "research_analyst", displayName: "Ar-Ge Analisti", phase: 1, activeInPhase1: true },
  { code: "qa_engineer", displayName: "Kalite Güvence Mühendisi", phase: 1, activeInPhase1: true },
  {
    code: "electronics_engineer",
    // Eski ajan rol tablosu (DB tohumu); terminal ekibi 2026-10-16'dan beri genel çalışanlar (team.ts).
    displayName: "Elektronik Mühendisi",
    phase: 2,
    // 2026-09-27: KiCad ile açıldı (Direktör kararı).
    activeInPhase1: true,
  },
  {
    code: "mechanical_engineer",
    displayName: "Mekanik Mühendis",
    phase: 2,
    // 2026-09-27: Blender ile erken açıldı (Direktör kararı); SolidWorks sonra.
    activeInPhase1: true,
  },
  { code: "creative_designer", displayName: "Kreatif Tasarımcı", phase: 4, activeInPhase1: false },
  { code: "document_manager", displayName: "Doküman Yöneticisi", phase: 4, activeInPhase1: false },
  {
    code: "operations_assistant",
    displayName: "Operasyon Asistanı",
    phase: 4,
    activeInPhase1: false,
  },
];

export const PROJECT_CATEGORIES = ["aktif", "kisisel", "beklemede", "kapali"] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export const APPROVAL_KINDS = ["plan", "teslim", "sinir", "kritik"] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];

export const APPROVAL_STATUSES = ["bekliyor", "onaylandi", "revize", "reddedildi"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const QUESTION_STATUSES = ["bekliyor", "cevaplandi"] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

export const EVENT_KINDS = ["durum", "eylem", "arac", "log", "hata", "not"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const ROLE_STATES = ["calisiyor", "bekliyor", "bosta", "erisilemez"] as const;
export type RoleState = (typeof ROLE_STATES)[number];

export const TOOL_KINDS = ["mcp", "yerlesik", "betik"] as const;
export const TOOL_COST_TYPES = ["abonelik", "ucretsiz", "kullanim"] as const;
export const TOOL_RISK_LEVELS = ["okuma", "yazma", "dis_etki"] as const;

export const QUOTA_SOURCES = ["claude", "recraft", "higgsfield"] as const;
export type QuotaSource = (typeof QUOTA_SOURCES)[number];

export const NODES = ["masaustu"] as const;

/** Varsayılan ayarlar (settings tablosu seed'i). */
export const DEFAULT_SETTINGS = {
  quiet_hours: "00:00-08:00",
  max_parallel_tasks: "2",
  qa_max_attempts: "2",
} as const;

export const WEB_PORT_DEFAULT = 4100;
export const WEB_HOST = "127.0.0.1";

/**
 * Ayrı koordinatör oturumu olmayan projeler (2026-10-30, kullanıcı: iki koordinatör örtüşüyordu): işleri genel
 * ("Tüm projeler") oturumunda yürür. Kenar çubuğunda görünmez; `[<slug>]` etiketli ekip cevabı ve onay/kuyruk
 * mesajı genel sohbete tek kopya düşer. Eski sohbet geçmişi arşivde kalır.
 */
export const GENERAL_COORDINATOR_PROJECTS: readonly string[] = ["workspace"];

/** Proje genel koordinatörde mi yürür (kendi oturumu yok)? */
export function isGeneralCoordinator(slug: string | null | undefined): boolean {
  return !!slug && GENERAL_COORDINATOR_PROJECTS.includes(slug.toLowerCase());
}
