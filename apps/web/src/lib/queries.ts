// Arayüzün okuduğu veriler. Sunucu bileşenlerinde her istekte çalışır.
import { and, asc, desc, eq, inArray, notInArray } from "drizzle-orm";
import { visibleUpdate, type UpdateStatus } from "@/lib/update-status";
import {
  approvals,
  getAutoRun,
  getTeamActivity,
  listQueue,
  projects,
  projectOrderRead,
  sortByProjectOrder,
  questions,
  roleStatus,
  roles,
  taskCommands,
  taskEvents,
  tasks,
  type Approval,
  type Project,
  type Question,
  type QueueItem,
  type RoleStatusRow,
  type TeamActivity,
  type Task,
  readSetting,
} from "@workspace/db";
import type { TaskStatus } from "@workspace/shared";
import { currentRoots, type DeliveryRoot } from "./deliveries";
import { getDb } from "./db";
import { UPDATE_RECORD_KEY, VERSION_STATUS_KEY } from "@workspace/shared";
import { parseLiveUpdateRecord, parseVersionSummary } from "@workspace/shared";

export type { Approval, Project, Question, Task };

const CLOSED: TaskStatus[] = ["kapandi", "iptal"];
/** "Devam edenler" dışında tutulan durumlar: kapananlar ve kararı Direktör'de olanlar (onay listesinde). */
const NOT_IN_PROGRESS: TaskStatus[] = [...CLOSED];

/** Açık projeler, kenar çubuğundaki sürükle-bırak sırasıyla (kayıt yoksa öncelik sırası). */
export function getProjects(): Project[] {
  const db = getDb();
  const list = db
    .select()
    .from(projects)
    .where(notInArray(projects.category, ["kapali"]))
    .orderBy(asc(projects.priority), asc(projects.name))
    .all();
  return sortByProjectOrder(list, projectOrderRead(db));
}

/** Teslim kökleri: kapalı projeler dahil tüm DB projeleri + kayıtsız proje klasörleri. */
export function getDeliveryRoots(): DeliveryRoot[] {
  return currentRoots(getDb().select().from(projects).all());
}

export function findProject(slug: string | undefined): Project | undefined {
  if (!slug) return undefined;
  return getDb().select().from(projects).where(eq(projects.slug, slug)).get();
}

export interface TeamMember extends RoleStatusRow {
  displayName: string;
  active: boolean;
  task: Pick<Task, "id" | "title" | "projectId"> | null;
}

export function getTeam(): TeamMember[] {
  const db = getDb();
  const rows = db
    .select({ status: roleStatus, role: roles })
    .from(roleStatus)
    .innerJoin(roles, eq(roles.code, roleStatus.role))
    .all();
  const taskIds = rows.map((r) => r.status.taskId).filter((x): x is string => !!x);
  const taskRows = taskIds.length
    ? db
        .select({ id: tasks.id, title: tasks.title, projectId: tasks.projectId })
        .from(tasks)
        .where(inArray(tasks.id, taskIds))
        .all()
    : [];
  const order = ["coordinator", "software_engineer", "research_analyst", "qa_engineer"];
  return rows
    .map((r) => ({
      ...r.status,
      displayName: r.role.displayName,
      active: r.role.active,
      task: taskRows.find((t) => t.id === r.status.taskId) ?? null,
    }))
    .sort((a, b) => {
      const ia = order.indexOf(a.role);
      const ib = order.indexOf(b.role);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
}

export interface ApprovalItem extends Approval {
  task: Task;
  project: Project;
}

export interface QuestionItem extends Question {
  task: Task;
  project: Project;
}

export interface TaskItem extends Task {
  project: Project;
  currentStep: string | null;
  pendingQuestions: number;
}

export interface Overview {
  approvals: ApprovalItem[];
  questions: QuestionItem[];
  inProgress: TaskItem[];
  completed: (TaskItem & { outcome: string | null })[];
}

export function getOverview(projectId?: string): Overview {
  const db = getDb();
  const projectMap = new Map(
    db
      .select()
      .from(projects)
      .all()
      .map((p) => [p.id, p]),
  );
  const scope = (t: Task) => !projectId || t.projectId === projectId;

  const allTasks = db.select().from(tasks).orderBy(desc(tasks.createdAt)).all().filter(scope);
  const taskMap = new Map(allTasks.map((t) => [t.id, t]));
  const withProject = <T extends { taskId: string }>(rows: T[]) =>
    rows.flatMap((r) => {
      const task = taskMap.get(r.taskId);
      const project = task && projectMap.get(task.projectId);
      return task && project ? [{ ...r, task, project }] : [];
    });

  const pendingApprovals = withProject(
    db
      .select()
      .from(approvals)
      .where(eq(approvals.status, "bekliyor"))
      .orderBy(asc(approvals.createdAt))
      .all(),
  );
  const pendingQuestions = withProject(
    db
      .select()
      .from(questions)
      .where(eq(questions.status, "bekliyor"))
      .orderBy(desc(questions.urgent), asc(questions.createdAt))
      .all(),
  );

  const steps = new Map(
    db
      .select()
      .from(roleStatus)
      .all()
      .filter((r) => r.taskId && r.currentStep)
      .map((r) => [r.taskId!, r.currentStep!]),
  );
  const questionCount = new Map<string, number>();
  for (const q of pendingQuestions) {
    questionCount.set(q.taskId, (questionCount.get(q.taskId) ?? 0) + 1);
  }
  const toItem = (t: Task): TaskItem => ({
    ...t,
    project: projectMap.get(t.projectId)!,
    currentStep: steps.get(t.id) ?? null,
    pendingQuestions: questionCount.get(t.id) ?? 0,
  });

  const awaitingDirector = new Set(pendingApprovals.map((a) => a.taskId));
  const inProgress = allTasks
    .filter((t) => !NOT_IN_PROGRESS.includes(t.status))
    .filter((t) => !(t.status === "karar" && awaitingDirector.has(t.id)))
    .filter((t) => !(t.status === "plan_onayi" && awaitingDirector.has(t.id)))
    .map(toItem)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const completed = allTasks
    .filter((t) => CLOSED.includes(t.status))
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""))
    .slice(0, 10)
    .map((t) => {
      const last = db
        .select()
        .from(approvals)
        .where(and(eq(approvals.taskId, t.id), inArray(approvals.kind, ["teslim", "kritik"])))
        .orderBy(desc(approvals.createdAt))
        .get();
      return { ...toItem(t), outcome: last?.status ?? null };
    });

  return { approvals: pendingApprovals, questions: pendingQuestions, inProgress, completed };
}

export function getApproval(id: string): ApprovalItem | undefined {
  const db = getDb();
  const approval = db.select().from(approvals).where(eq(approvals.id, id)).get();
  if (!approval) return undefined;
  const task = db.select().from(tasks).where(eq(tasks.id, approval.taskId)).get();
  const project = task && db.select().from(projects).where(eq(projects.id, task.projectId)).get();
  return task && project ? { ...approval, task, project } : undefined;
}

export function getTaskDetail(id: string) {
  const db = getDb();
  const task = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!task) return undefined;
  const project = db.select().from(projects).where(eq(projects.id, task.projectId)).get()!;
  const events = db
    .select()
    .from(taskEvents)
    .where(eq(taskEvents.taskId, id))
    .orderBy(asc(taskEvents.id))
    .all();
  const qs = db
    .select()
    .from(questions)
    .where(eq(questions.taskId, id))
    .orderBy(asc(questions.createdAt))
    .all();
  const aps = db
    .select()
    .from(approvals)
    .where(eq(approvals.taskId, id))
    .orderBy(asc(approvals.createdAt))
    .all();
  const workers = db
    .select()
    .from(roleStatus)
    .where(and(eq(roleStatus.taskId, id)))
    .all();
  const commands = db
    .select()
    .from(taskCommands)
    .where(eq(taskCommands.taskId, id))
    .orderBy(asc(taskCommands.createdAt))
    .all();
  const pending = commands.find((c) => c.status === "bekliyor")?.kind ?? null;
  const last = commands.at(-1);
  const lastRejected =
    last?.status === "reddedildi" &&
    last.appliedAt &&
    Date.now() - new Date(last.appliedAt).getTime() < 5 * 60_000
      ? (last.note ?? "")
      : null;
  return {
    task,
    project,
    events,
    questions: qs,
    approvals: aps,
    workers,
    pendingCommand: pending,
    lastRejectedCommand: lastRejected,
  };
}

export function coordinatorHeartbeat(): string | null {
  return readSetting(getDb(), "coordinator_heartbeat") ?? null;
}

export type { UpdateStatus };

/** Workspace'in kendi güncellemesinin son durumu (PLAN bölüm 10). */
export function updateStatus(): UpdateStatus | null {
  return parseLiveUpdateRecord(readSetting(getDb(), UPDATE_RECORD_KEY)) as UpdateStatus | null;
}

/** Ham kayıt ve okunduğu an: ana ekranın hapı ilk çizimde sunucuyla aynı sonucu versin diye. */
export function updateSnapshot(): { record: UpdateStatus | null; now: number } {
  return { record: updateStatus(), now: Date.now() };
}

/** Koordinatör sürüm durumunu bu süredir yazmadıysa bayat (api/update ile aynı sınır). */
const VERSION_STALE_MS = 30_000;

/** Çalışan sürüm sağlıklı mı: koordinatör ayakta ve sürüm durumunu taze yayınlıyor. */
export function runningVersionHealthy(now = Date.now()): boolean {
  const summary = parseVersionSummary(readSetting(getDb(), VERSION_STATUS_KEY));
  return !!summary && now - Date.parse(summary.time) <= VERSION_STALE_MS;
}

/** Ana ekranda gösterilecek güncelleme bildirimi (süresi geçmişse null). */
export function visibleUpdateStatus(now = Date.now()): UpdateStatus | null {
  return visibleUpdate(updateStatus(), now, runningVersionHealthy(now));
}

/** Direktör'ün kararını bekleyen onay ve soru sayısı (kenar çubuğu rozeti). */
export function pendingCount(): number {
  const db = getDb();
  const a = db.select().from(approvals).where(eq(approvals.status, "bekliyor")).all().length;
  const q = db.select().from(questions).where(eq(questions.status, "bekliyor")).all().length;
  const k = getQueueState().items.filter((i) => i.status === "onay_bekliyor").length;
  return a + q + k;
}

export interface QueueState {
  items: QueueItem[];
  autoRun: boolean;
  team: TeamActivity | null;
}

/**
 * Kuyruk + otomatik yürütme bayrağı + ekip etkinliği. Kuyruk tablosu henüz yoksa (koordinatör
 * migrasyonu uygulamadan önce) boş döner; sayfalar bu yüzden çökmez.
 */
export function getQueueState(): QueueState {
  const db = getDb();
  try {
    return { items: listQueue(db), autoRun: getAutoRun(db), team: getTeamActivity(db) };
  } catch (err) {
    if (err instanceof Error && /no such table/i.test(err.message)) {
      return { items: [], autoRun: true, team: null };
    }
    throw err;
  }
}

const HEARTBEAT_STALE_MS = 15_000;

/** Koordinatör kalp atışı 15 sn'den eskiyse kapalı sayılır. */
export function coordinatorIsDown(now = Date.now()): boolean {
  const beat = coordinatorHeartbeat();
  return !beat || now - new Date(beat).getTime() > HEARTBEAT_STALE_MS;
}
