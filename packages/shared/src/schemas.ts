// zod şemaları: ortam değişkenleri, plan adımları, kullanıcı girdileri.
import { z } from "zod";
import { ROLE_CODES, TASK_SIZES } from "./constants";

export const envSchema = z.object({
  WORKSPACE_ROOT: z.string().min(1),
  DB_PATH: z.string().min(1),
  WORKTREE_DIR: z.string().min(1),
  LOG_DIR: z.string().min(1),
  WEB_PORT: z.coerce.number().int().positive().default(4100),
  CLAUDE_AUTH: z.enum(["subscription", "apikey"]).default("subscription"),
  MODEL_COORDINATOR: z.string().default(""),
  MODEL_WORKER: z.string().default(""),
  MAX_PARALLEL_TASKS: z.coerce.number().int().min(1).default(2),
  QA_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(2),
  QUIET_HOURS: z
    .string()
    .regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/)
    .default("00:00-08:00"),
});
export type Env = z.infer<typeof envSchema>;

/** Planlama çağrısının yapılandırılmış çıktısı (PLAN 9.4 adım 3). */
export const planStepSchema = z.object({
  step: z.number().int().min(1),
  role: z.enum(ROLE_CODES),
  /** Direktör'e gösterilen kısa başlık (3–6 kelime, dosya yolu yok). Eski planlarda olmayabilir. */
  title: z.string().max(80).optional(),
  description: z.string().min(1),
  estimatedMinutes: z.number().int().min(1),
});
export type PlanStep = z.infer<typeof planStepSchema>;

/** Teslimde Direktör için yazılan düz özet: ne yapıldı, bilmesi gerekenler. Teknik ayrıntı yok. */
export const directorSummarySchema = z.object({
  ozet: z.string().min(1).max(320),
  maddeler: z.array(z.string().min(1).max(160)).max(3).default([]),
});
export type DirectorSummary = z.infer<typeof directorSummarySchema>;

export const planSchema = z.object({
  steps: z.array(planStepSchema).min(1),
  learningOpportunity: z.string().nullable().default(null),
  notes: z.string().nullable().default(null),
});
export type Plan = z.infer<typeof planSchema>;

/** Netleştirme çağrısının yapılandırılmış çıktısı (PLAN 9.4 adım 1). Sorular `soru_sor` aracıyla ayrıca kaydedilir. */
export const clarificationSchema = z.object({
  projectSlug: z.string().min(1).nullable(),
  size: z.enum(TASK_SIZES),
  title: z.string().min(1).max(120),
  // Üst sınır geniş tutulur: aşımda şema hatası netleştirmeyi kilitliyordu; kısalık istemle sağlanır.
  summary: z.string().min(1).max(2000),
  needsAnswers: z.boolean().default(false),
  /** Boyutlama sinyali: işin dokunacağı tahmini dosyalar (her boyutta); bilinmiyorsa null. */
  files: z.array(z.string()).nullable().default(null),
  /** Boyutlama sinyali: talebin belirsizlik düzeyi; emin değilse "orta". */
  uncertainty: z.enum(["dusuk", "orta", "yuksek"]).nullable().default(null),
  /** Hızlı yol ipucu: küçük işin dokunacağı tahmini dosyalar; emin değilse null. Son kararı kurallar verir. */
  fastPathFiles: z.array(z.string()).nullable().default(null),
  /** Hızlı yol ipucu: dışarıya gönderim, yayın, kurulum veya ağ işi var mı; emin değilse null. */
  externalEffect: z.boolean().nullable().default(null),
});
export type Clarification = z.infer<typeof clarificationSchema>;

/** "Ne yapalım?" kutusundan gelen talep. */
export const createTaskRequestSchema = z.object({
  text: z.string().trim().min(3).max(4000),
  projectId: z.string().min(1).optional(),
});
export type CreateTaskRequest = z.infer<typeof createTaskRequestSchema>;

/** Bir plan adımının (veya KG düzeltme turunun) yapılandırılmış sonucu. */
export const stepResultSchema = z.object({
  summary: z.string().min(1).max(3000),
  filesChanged: z.array(z.string()).default([]),
  verification: z.string().max(1500).default(""),
  openItems: z.array(z.string()).default([]),
  /** Adımda verilen küçük kararlar; onayla kararlar.md'ye "Koordinatör" etiketiyle yazılır. */
  decisions: z
    .array(
      z.object({
        decision: z.string().min(1).max(300),
        reason: z.string().max(500).default(""),
      }),
    )
    .default([]),
  blockedReason: z.string().nullable().default(null),
});
export type StepResult = z.infer<typeof stepResultSchema>;

/** KG Mühendisi'nin yapılandırılmış sonucu (PLAN 9.4 adım 6). */
export const qaIssueSchema = z.object({
  severity: z.enum(["engel", "onemli", "kucuk"]),
  description: z.string().min(1).max(1500),
  file: z.string().nullable().default(null),
  fix: z.string().max(1500).nullable().default(null),
});
export type QaIssue = z.infer<typeof qaIssueSchema>;

export const qaResultSchema = z.object({
  passed: z.boolean(),
  summary: z.string().min(1).max(2000),
  issues: z.array(qaIssueSchema).default([]),
});
export type QaResult = z.infer<typeof qaResultSchema>;

/** Yürütme ilerlemesi; yeniden başlatmada kaldığı yerden devam için (PLAN 9.4 dayanıklılık). */
export interface TaskProgress {
  /** Tamamlanan plan adımı numaraları. */
  completedSteps: number[];
  /** Adım özetleri (sonraki adımlara ve KG'ye bağlam). */
  stepResults: {
    step: number;
    summary: string;
    filesChanged: string[];
    decisions?: { decision: string; reason: string }[];
  }[];
  /** Kaçıncı KG turu (0 = henüz KG yok). */
  qaRound: number;
  /** Son KG'de bulunan sorunlar (düzeltme turu için). */
  qaIssues: QaIssue[];
  /** Düzeltme turu tamamlandı mı (KG'ye dönmeden önce). */
  fixDone: boolean;
  /** Yürütme ajanının oturum kimliği: duraklatma, kota ve yeniden başlatmadan sonra sürdürülür. */
  sessionId?: string | null;
  /** Ana dalla birleştirme çakışması sayısı; >0 ise teslim otomatik birleşmez. */
  mergeConflicts?: number;
  /** Direktör'ün revize notları (teslim kararından). */
  revisionNotes?: string[];
}
