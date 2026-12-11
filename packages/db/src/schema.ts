// Drizzle şeması — PLAN.md bölüm 9.3. Tanımlayıcılar İngilizce, enum değerleri plandaki gibi.
// Zaman damgaları ISO-8601 metin olarak tutulur. JSON alanları text(json).
import {
  customType,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
  APPROVAL_PREVIEW_LEGACY_KEYS,
  CHAT_ACTION_LEGACY_KEYS,
  MEETING_AGENDA_LEGACY_KEYS,
  withNewKeys,
} from "@workspace/shared";
import type {
  TodoColumn,
  ApprovalKind,
  ApprovalStatus,
  ChatAction,
  ChatRole,
  ChatStatus,
  MeetingAgendaEntry,
  EventKind,
  PlanStep,
  ProjectCategory,
  QuestionStatus,
  QuotaSource,
  RoleCode,
  RoleState,
  TaskCommandKind,
  TaskProgress,
  TaskSize,
  TaskStatus,
} from "@workspace/shared";

/** `chat_messages.actions`: JSON; eski (Türkçe) alan adlı kayıtlar okunurken yeni adlara çevrilir. */
const chatActionsJson = customType<{ data: ChatAction[]; driverData: string }>({
  dataType: () => "text",
  toDriver: (v) => JSON.stringify(v),
  fromDriver: (v) => withNewKeys<ChatAction[]>(JSON.parse(v), CHAT_ACTION_LEGACY_KEYS),
});

/** `meetings.agenda`: JSON; eski (Türkçe) alan adlı kayıtlar okunurken yeni adlara çevrilir. */
const meetingAgendaJson = customType<{ data: MeetingAgendaEntry[]; driverData: string }>({
  dataType: () => "text",
  toDriver: (v) => JSON.stringify(v),
  fromDriver: (v) => withNewKeys<MeetingAgendaEntry[]>(JSON.parse(v), MEETING_AGENDA_LEGACY_KEYS),
});

/** `approvals.previews`: JSON dizi; "dosyalar" önizlemesindeki eski dosya alanları (`ad`, `boyut`) çevrilir. */
const approvalPreviewsJson = customType<{ data: unknown[]; driverData: string }>({
  dataType: () => "text",
  toDriver: (v) => JSON.stringify(v),
  fromDriver: (v) => withNewKeys<unknown[]>(JSON.parse(v), APPROVAL_PREVIEW_LEGACY_KEYS),
});

const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey().$defaultFn(newId),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").$type<ProjectCategory>().notNull(),
  priority: integer("priority").notNull().default(100),
  repoPath: text("repo_path").notNull(),
  accentColor: text("accent_color").notNull().default("blue"),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

export const roles = sqliteTable("roles", {
  code: text("code").$type<RoleCode>().primaryKey(),
  displayName: text("display_name").notNull(),
  description: text("description").notNull().default(""),
  node: text("node").notNull().default("masaustu"),
  active: integer("active", { mode: "boolean" }).notNull().default(false),
  allowedTools: text("allowed_tools", { mode: "json" }).$type<string[]>().notNull().default([]),
});

export const tools = sqliteTable("tools", {
  id: text("id").primaryKey().$defaultFn(newId),
  name: text("name").notNull().unique(),
  kind: text("kind").notNull(), // mcp | yerlesik | betik
  connection: text("connection", { mode: "json" })
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  costType: text("cost_type").notNull(), // abonelik | ucretsiz | kullanim
  risk: text("risk").notNull(), // okuma | yazma | dis_etki
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const subscriptions = sqliteTable("subscriptions", {
  id: text("id").primaryKey().$defaultFn(newId),
  name: text("name").notNull(),
  /** Dönem ücreti (aylıkta aylık, yıllıkta yıllık tutar; ad geçmişten kaldı). */
  monthlyFee: real("monthly_fee").notNull().default(0),
  currency: text("currency").notNull().default("USD"),
  /** Bir sonraki yenileme günü (YYYY-AA-GG); geçince dönem kadar ileri alınır. */
  renewalDate: text("renewal_date"),
  notes: text("notes").notNull().default(""),
  period: text("period").$type<"aylik" | "yillik">().notNull().default("aylik"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
});

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    parentId: text("parent_id"),
    title: text("title").notNull().default(""),
    requestText: text("request_text").notNull(),
    summary: text("summary"),
    size: text("size").$type<TaskSize>(),
    /** Boyut kararının tek satırlık gerekçesi ("orta · normal akış — 3 dosya, dış etki"). */
    sizeReason: text("size_reason"),
    /** Netleştirmenin tahmin ettiği dokunulacak dosyalar (paralel yürütmede çakışma denetimi). */
    estimatedFiles: text("estimated_files", { mode: "json" }).$type<string[]>(),
    status: text("status").$type<TaskStatus>().notNull().default("talep"),
    role: text("role").$type<RoleCode>(),
    order: integer("order").notNull().default(0),
    attemptCount: integer("attempt_count").notNull().default(0),
    branch: text("branch"),
    worktreePath: text("worktree_path"),
    plan: text("plan", { mode: "json" }).$type<PlanStep[]>(),
    progress: text("progress", { mode: "json" }).$type<TaskProgress>(),
    /** Duraklatılınca dönülecek durum (M6). */
    resumeStatus: text("resume_status").$type<TaskStatus>(),
    /** Görev hızlı yoldan mı geçiyor (küçük, tek dosyalık, düşük riskli iş). */
    fastPath: integer("fast_path", { mode: "boolean" }).notNull().default(false),
    /** Hızlı yoldan çıkıldıysa nedeni ("<kod>: <ayrıntı>"); hiç çıkılmadıysa null. */
    fastPathExitReason: text("fast_path_exit_reason"),
    /** Direktör sohbetten geri bildirim verdi: görevin kısa ilerlemesi sohbete düşer. */
    chatFollow: integer("chat_follow", { mode: "boolean" }).notNull().default(false),
    resultSummary: text("result_summary"),
    error: text("error"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
    completedAt: text("completed_at"),
  },
  (t) => [index("tasks_project_status_idx").on(t.projectId, t.status)],
);

export const taskEvents = sqliteTable(
  "task_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id),
    at: text("at").notNull().$defaultFn(now),
    kind: text("kind").$type<EventKind>().notNull(),
    role: text("role").$type<RoleCode>(),
    message: text("message").notNull(),
    data: text("data", { mode: "json" }).$type<Record<string, unknown>>(),
  },
  (t) => [index("task_events_task_idx").on(t.taskId, t.id)],
);

export const approvals = sqliteTable(
  "approvals",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id),
    kind: text("kind").$type<ApprovalKind>().notNull(),
    status: text("status").$type<ApprovalStatus>().notNull().default("bekliyor"),
    summary: text("summary").notNull(),
    previews: approvalPreviewsJson("previews").notNull().default([]),
    memoryDiff: text("memory_diff"),
    requestedAction: text("requested_action", { mode: "json" }).$type<Record<string, unknown>>(),
    decisionNote: text("decision_note"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    decidedAt: text("decided_at"),
  },
  (t) => [index("approvals_status_idx").on(t.status)],
);

export const questions = sqliteTable(
  "questions",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id),
    question: text("question").notNull(),
    options: text("options", { mode: "json" }).$type<string[]>().notNull().default([]),
    urgent: integer("urgent", { mode: "boolean" }).notNull().default(false),
    answer: text("answer"),
    status: text("status").$type<QuestionStatus>().notNull().default("bekliyor"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    answeredAt: text("answered_at"),
  },
  (t) => [index("questions_status_idx").on(t.status)],
);

/** Ajanların hafıza önerileri (hafiza_oner). Teslimde diff'e dönüşür, yalnızca onayla işlenir. */
export const memoryProposals = sqliteTable(
  "memory_proposals",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id),
    file: text("file").notNull(),
    op: text("op").$type<"ekle" | "degistir">().notNull(),
    text: text("text").notNull(),
    old: text("old"),
    role: text("role").$type<RoleCode>(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("memory_proposals_task_idx").on(t.taskId)],
);

/**
 * Direktör müdahaleleri (M6). Web yalnızca satır yazar; koordinatör bir sonraki tikte uygular.
 * `yonlendir` satırları aynı zamanda görevin talimat geçmişidir (sonraki ajan çağrılarına eklenir).
 */
export const taskCommands = sqliteTable(
  "task_commands",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    taskId: text("task_id")
      .notNull()
      .references(() => tasks.id),
    kind: text("kind").$type<TaskCommandKind>().notNull(),
    text: text("text"),
    status: text("status")
      .$type<"bekliyor" | "uygulandi" | "reddedildi">()
      .notNull()
      .default("bekliyor"),
    note: text("note"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    appliedAt: text("applied_at"),
  },
  (t) => [index("task_commands_status_idx").on(t.status)],
);

/**
 * Sohbet (ana ekran): tek, kalıcı konuşma. Web Direktör satırı yazar; koordinatör yanıtı akıtarak
 * (yazıyor → tamam) günceller ve yeni onay/soru/engel için bildirim satırı ekler.
 */
export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: text("at").notNull().$defaultFn(now),
    role: text("role").$type<ChatRole>().notNull(),
    content: text("content").notNull().default(""),
    status: text("status").$type<ChatStatus>().notNull(),
    actions: chatActionsJson("actions").notNull().default([]),
    /** Direktör yazarken seçili olan proje (bağlam). */
    projectId: text("project_id"),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [
    index("chat_messages_status_idx").on(t.status),
    index("chat_messages_updated_idx").on(t.updatedAt),
  ],
);

export const roleStatus = sqliteTable("role_status", {
  role: text("role").$type<RoleCode>().primaryKey(),
  status: text("status").$type<RoleState>().notNull().default("bosta"),
  taskId: text("task_id"),
  currentStep: text("current_step"),
  startedAt: text("started_at"),
});

export const meetings = sqliteTable("meetings", {
  id: text("id").primaryKey().$defaultFn(newId),
  kind: text("kind").notNull(),
  at: text("at").notNull().$defaultFn(now),
  agenda: meetingAgendaJson("agenda").notNull().default([]),
  decisions: text("decisions", { mode: "json" }).$type<unknown[]>().notNull().default([]),
});

/** Hatırlatıcılar ve tekrarlayan işler (zamanlar UTC; konuşma İstanbul saatiyle). */
export const reminders = sqliteTable("reminders", {
  id: text("id").primaryKey().$defaultFn(newId),
  /** hatirlatma: sohbete not düşer; gorev: zamanı gelince görev açılır. */
  kind: text("kind").notNull(),
  text: text("text").notNull(),
  projectId: text("project_id"),
  /** Bir sonraki çalışma (UTC ISO). */
  nextAt: text("next_at").notNull(),
  /** yok | gunluk | hafta_ici | haftalik | aylik */
  rule: text("rule").notNull().default("yok"),
  day: integer("day"),
  /** "SS:DD" İstanbul (tekrarlayanlarda). */
  time: text("time").notNull().default("09:00"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  lastRunAt: text("last_run_at"),
  createdAt: text("created_at").notNull().$defaultFn(now),
});

/** Web Push abonelikleri (iPhone/masaüstü): tarayıcının verdiği uç nokta ve anahtarlar. */
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  /** Kısa cihaz etiketi (tarayıcı/işletim sistemi). */
  label: text("label").notNull().default(""),
  createdAt: text("created_at").notNull().$defaultFn(now),
  /** Son başarısız gönderim (410/404 gelirse abonelik silinir). */
  lastError: text("last_error"),
});

export const quotaUsage = sqliteTable("quota_usage", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: text("at").notNull().$defaultFn(now),
  source: text("source").$type<QuotaSource>().notNull(),
  taskId: text("task_id"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  costEstimate: real("cost_estimate").notNull().default(0),
  note: text("note"),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/** İş kuyruğu: Direktör'ün önceden yazdığı görevler; ekip boşaldıkça koordinatöre sırayla verilir. */
export const queueItems = sqliteTable(
  "queue_items",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    /** Kısa, okunur sıra numarası (CLI'da `kuyruk bitti 7`). */
    no: integer("no").notNull().unique(),
    text: text("text").notNull(),
    /** Proje slug'ı; boşsa koordinatör karar verir. */
    projectId: text("project_id"),
    /** Küçük olan önce. */
    position: real("position").notNull(),
    status: text("status").$type<QueueStatus>().notNull().default("bekliyor"),
    summary: text("summary"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
  },
  (t) => [index("queue_items_status_idx").on(t.status, t.position)],
);

export type QueueStatus = "bekliyor" | "suruyor" | "bitti" | "takildi" | "onay_bekliyor" | "iptal";
export type QueueItem = typeof queueItems.$inferSelect;

/** Koordinatör sohbeti (SDK oturumu): arayüzde gösterilen öğeler. `data` SohbetOge JSON'u. */
export const chatItems = sqliteTable(
  "chat_items",
  {
    /** Sıra için artan kimlik; öğe kimliği (`item_id`) arayüzün kullandığıdır. */
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    itemId: text("item_id").notNull().unique(),
    at: text("at").notNull().$defaultFn(now),
    kind: text("kind").notNull(),
    data: text("data").notNull(),
    /** Koordinatör oturumunun projesi (slug); null = genel oturum (2026-10-09). */
    project: text("project"),
  },
  (t) => [
    index("chat_items_at_idx").on(t.at),
    index("chat_items_project_idx").on(t.project, t.seq),
  ],
);

export type ChatItemRow = typeof chatItems.$inferSelect;

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type Role = typeof roles.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type TaskEvent = typeof taskEvents.$inferSelect;
export type Approval = typeof approvals.$inferSelect;
export type Question = typeof questions.$inferSelect;
export type RoleStatusRow = typeof roleStatus.$inferSelect;
export type MemoryProposal = typeof memoryProposals.$inferSelect;
export type TaskCommand = typeof taskCommands.$inferSelect;
export type ChatMessage = typeof chatMessages.$inferSelect;

/**
 * Onay kartları (Onaylar sayfası, 2026-10-08): ekibin Direktör'e sunduğu tek-karar kartları.
 * Ekip `onay ac` ile açar; Direktör Onayla / Düzelt / Reddet der; kararın işlenmesi (dalı
 * birleştirme, yayın betiği, uzmana not, profile ret satırı) koordinatör döngüsündedir.
 */
export const approvalCards = sqliteTable(
  "approval_cards",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    /** Kısa sıra numarası (`onay liste`, sesli okuma). */
    no: integer("no").notNull().unique(),
    title: text("title").notNull(),
    /** Tek cümle özet. */
    summary: text("summary").notNull(),
    project: text("project"),
    /** Görsel/video dosya yolu ya da önizleme adresi (http…). Önce/sonra kartında "sonra". */
    preview: text("preview"),
    /** Değişiklikten önceki hâlin görseli (önce/sonra karşılaştırması). */
    before: text("before_image"),
    /** JSON dizi: ek görsel/video yolları (galeri; ör. farklı ekran boyutları, açılar). */
    images: text("images").notNull().default("[]"),
    /** Teknik ayrıntı (dosyalar, ölçümler, yöntem); kartta katlı durur. */
    technical: text("technical"),
    rationale: text("rationale"),
    /** JSON dizi: ["alternatif 1", …] */
    alternatives: text("alternatives").notNull().default("[]"),
    risk: integer("risk").$type<ApprovalRisk>().notNull().default(1),
    action: text("action").$type<ApprovalAction>().notNull().default("birlestir"),
    /** Kartı açan rol (Düzelt notu ona gider). */
    role: text("role"),
    branch: text("branch"),
    commit: text("commit"),
    /** Dalın worktree'si (Onayla → `calisma teslim` burada). */
    worktree: text("worktree"),
    /** Yayın kartında Onayla ile çalışan komut (kart üzerinde açıkça gösterilir). */
    publishCommand: text("publish_command"),
    status: text("status").$type<ApprovalCardStatus>().notNull().default("bekliyor"),
    /** Direktör kararı işlenmeyi bekliyor mu (koordinatör döngüsü alır). */
    decision: text("decision").$type<ApprovalDecision>(),
    note: text("note"),
    /** Kararın sonucu: birleşen commit, hata çıktısı, iletilen mesaj. */
    result: text("result"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    decidedAt: text("decided_at"),
    processedAt: text("processed_at"),
  },
  (t) => [index("approval_cards_status_idx").on(t.status, t.no)],
);

export type ApprovalRisk = 0 | 1 | 2;
export type ApprovalAction = "birlestir" | "yayinla" | "bilgi";
/** bekliyor → (karar) isleniyor → onaylandi | revizede | reddedildi | hata; revizede kart yeniden açılınca bekliyor. */
// koordinatorde: onaylı birleştirme başarısız (çakışma, kontrol, onaydan sonra commit); kullanıcıya dönmez,
//   koordinatör düzeltir ve `onay birlestir <n>` ile tamamlar (→ onaylandi).
// kapandi: koordinatör `onay kapat <n> "neden"` ile işlem yapmadan kapattı (ör. iş zaten başka yoldan girdi);
//   ret değildir, profile yazılmaz.
// yeniden_onay: eski kayıtlar için (2026-10-09'da kısa süre kullanıldı; artık koordinatorde'ye gider).
export type ApprovalCardStatus =
  | "bekliyor"
  | "isleniyor"
  | "onaylandi"
  | "revizede"
  | "reddedildi"
  | "hata"
  | "yeniden_onay"
  | "koordinatorde"
  | "kapandi";
export type ApprovalDecision = "onayla" | "duzelt" | "reddet";
export type ApprovalCard = typeof approvalCards.$inferSelect;

/**
 * Yapılacaklar panosu (2026-11-14): kullanıcının kişisel işleri; dört sütun, kartlar sürüklenir.
 * Web sayfası (/yapilacaklar) ve koordinatörün `yapilacak` komutu aynı tabloyu yazar.
 */
export const todos = sqliteTable(
  "todos",
  {
    id: text("id").primaryKey().$defaultFn(newId),
    /** Kısa numara (`yapilacak tasi <no> …`). */
    no: integer("no").notNull().unique(),
    title: text("title").notNull(),
    note: text("note"),
    /** Proje etiketi: proje slug'ı ya da serbest etiket (ör. "kisisel"). */
    project: text("project"),
    /** İsteğe bağlı gün (YYYY-MM-DD). */
    date: text("date"),
    column: text("board_column").$type<TodoColumn>().notNull().default("yapilacak"),
    /** Sütun içi sıra (küçük üstte; araya ekleme için ondalık). */
    position: real("position").notNull(),
    /** Yapıldı sütununa giriş anı; eski bitenler bundan katlanır. */
    doneAt: text("done_at"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [index("todos_column_idx").on(t.column, t.position)],
);

export type Todo = typeof todos.$inferSelect;

/** Yol haritası (2026-12-03): projenin hedefi, aşamaları, maddeleri ve açık takıldı/karar kayıtları. */
export const pathTargets = sqliteTable("roadmap_goals", {
  project: text("project").primaryKey(),
  goal: text("goal").notNull(),
  approvedAt: text("approved_at"),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});

export const stages = sqliteTable(
  "roadmap_stages",
  {
    /** `<proje>:<a>` */
    id: text("id").primaryKey(),
    project: text("project").notNull(),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    criterion: text("criterion"),
    owner: text("owner").$type<"ekip" | "yonetici">().notNull().default("ekip"),
    status: text("status")
      .$type<"sirada" | "suruyor" | "beklemede" | "bitti">()
      .notNull()
      .default("sirada"),
    startedAt: text("started_at"),
    doneAt: text("done_at"),
    lastActivityAt: text("last_activity_at"),
  },
  (t) => [uniqueIndex("roadmap_stages_project_position_unique").on(t.project, t.position)],
);

export const stageItems = sqliteTable(
  "roadmap_stage_items",
  {
    /** `<proje>:<a>.<m>` */
    id: text("id").primaryKey(),
    stage: text("stage").notNull(),
    position: integer("position").notNull(),
    text: text("text").notNull(),
    closed: integer("closed").notNull().default(0),
    /** Kapanış anı (ISO); tarih bilinmiyorsa null. */
    doneAt: text("done_at"),
    taskNo: integer("task_no"),
  },
  (t) => [index("roadmap_stage_items_stage_idx").on(t.stage, t.position)],
);

export const pathRecords = sqliteTable("roadmap_records", {
  id: text("id").primaryKey().$defaultFn(newId),
  project: text("project").notNull(),
  stagePosition: integer("stage_position"),
  kind: text("kind").$type<"takildi" | "karar">().notNull(),
  text: text("text").notNull(),
  source: text("source"),
  createdAt: text("created_at").notNull().$defaultFn(now),
  closedAt: text("closed_at"),
});
