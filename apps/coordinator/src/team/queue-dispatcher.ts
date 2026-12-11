// İş kuyruğu dağıtıcısı: ekip bir süredir sessizse sıradaki görevi koordinatör terminaline yazar.
// Görev, koordinatör `kuyruk bitti|takildi|onay` çalıştırınca kapanır; kapanmazsa zaman aşımıyla takıldı sayılır.
import {
  finishQueueItem,
  getAutoRun,
  nextQueueItem,
  runningQueueItem,
  setTeamActivity,
  startQueueItem,
  type Db,
  type CoordinatorPermission,
  type QueueItem,
  type TeamStep,
  type TeamBackgroundCommand,
  type TeamWaiting,
  type TeamDelivered,
  type TeamOpenTask,
  type TeamContextDump,
  type TeamAction,
  type TeamTask,
  type TeamMessage,
  type TeamTodo,
} from "@workspace/db";
import { lastMessages } from "./activity";
import { address } from "@workspace/shared";

/** Tüm terminaller bu kadar sessizse ekip boşta sayılır. */
export const QUIET_MS = 90_000;
/** Arayüzde "çalışıyor" eşiği. */
export const WORKING_MS = 10_000;
export const TIMEOUT_MS = 2 * 60 * 60 * 1000;
export const COORDINATOR_ID = "koordinator";

export interface TeamLike {
  /** `busy` verilirse (SDK oturumu) çalışıyor/boşta bilgisi doğrudan ondan alınır. */
  snapshot(): {
    id: string;
    open: boolean;
    lastOutputAt: number;
    busy?: boolean;
    action?: TeamAction;
    lastDelivery?: string;
    context?: number | null;
    contextLevel?: "normal" | "esik" | "uyari";
    contextDump?: TeamContextDump;
    cleanup?: "not" | "dogrulama";
    steps?: TeamStep[];
    task?: TeamTask;
    turnStartedAt?: string;
    helpers?: number;
    fableHelpers?: number;
    model?: string;
    todo?: TeamTodo;
    backgroundCommands?: TeamBackgroundCommand[];
    waiting?: TeamWaiting;
    delivered?: TeamDelivered;
    openTask?: TeamOpenTask;
    leaving?: boolean;
  }[];
  /** Ekip içi SendMessage'lar (ekip atölyesi kâğıt uçakları). */
  messages?(now: number): TeamMessage[];
  /** Koordinatör oturumlarının bekleyen izin kartları (Toplantı sayfası). */
  izinler?(): CoordinatorPermission[];
  /** Koordinatör oturumlarının gerçek modeli ("genel" ya da proje slug'ı → model). */
  coordinatorModels?(): Record<string, string>;
  /** `proje` verilirse koordinatör mesajı o projenin oturumuna gider (yoksa genel). */
  submit(id: string, text: string, project?: string | null): boolean;
}

export function queueMessage(item: QueueItem): string {
  const n = item.no;
  const project = item.projectId ? ` · project: ${item.projectId}` : "";
  return (
    `[Queue #${n}${project}] ${item.text} ` +
    `— ${address()} is away right now; run the task with the team. If a risky step (push, going live, deleting, installing, ` +
    `spending money, sending anything outside) is needed, do not do it: finish everything else and ` +
    `run \`kuyruk onay ${n} "what needs approval"\`. When done run \`kuyruk bitti ${n} "short summary, file paths"\`, ` +
    `and if you cannot proceed run \`kuyruk takildi ${n} "reason"\`.`
  );
}

export type QueueTickResult =
  { kind: "yok" } | { kind: "zaman_asimi"; no: number } | { kind: "basladi"; no: number };

/** Ekip etkinliği değişmese de bu aralıkla yeniden yazılır (arayüz "güncel" saysın). */
export const ACTIVITY_LIVE_MS = 5000;
let lastActivity: { content: string; time: number } | null = null;
/**
 * Son çıktı damgası bu dilime yuvarlanır: terminal her parçada damgayı tazeler; ham ms değeri kaydı
 * (ve arayüzde altı kartı) saniyede birkaç kez boşuna değiştirirdi. Tüketicilerin ("x sn önce")
 * için 5 sn yeterli.
 */
export const LAST_OUTPUT_SLICE_MS = 5000;

/**
 * Ekip etkinliğini (çalışıyor/boşta, eylem, mesajlar) veritabanına yazar; içerik değiştiyse hemen,
 * değişmediyse en geç ETKINLIK_CANLI_MS'de bir. Kısa aralıkla çağrılır (index.ts, 500 ms): ofis
 * sahnesi durum değişimini ~1 sn içinde görür (eskiden yalnız 5 sn'lik kuyruk döngüsünde yazılıyordu).
 * Yazıldıysa true.
 */
export function writeTeamActivity(db: Db, team: TeamLike, now = Date.now()): boolean {
  const members = team.snapshot();
  const memberEntries = Object.fromEntries(
    members.map((m) => [
      m.id,
      {
        open: m.open,
        running: m.busy ?? (m.open && now - m.lastOutputAt < WORKING_MS),
        ...(m.action ? { action: m.action } : {}),
        ...(m.lastDelivery ? { lastDelivery: m.lastDelivery } : {}),
        ...(m.context != null ? { context: m.context } : {}),
        ...(m.contextLevel ? { contextLevel: m.contextLevel } : {}),
        ...(m.contextDump ? { contextDump: m.contextDump } : {}),
        ...(m.cleanup ? { cleanup: m.cleanup } : {}),
        ...(m.steps?.length ? { steps: m.steps } : {}),
        ...(m.task ? { task: m.task } : {}),
        ...(m.turnStartedAt ? { turnStartedAt: m.turnStartedAt } : {}),
        ...(m.todo ? { todo: m.todo } : {}),
        ...(m.helpers ? { helpers: m.helpers } : {}),
        ...(m.fableHelpers ? { fableHelpers: m.fableHelpers } : {}),
        ...(m.model ? { model: m.model } : {}),
        ...(m.backgroundCommands?.length ? { backgroundCommands: m.backgroundCommands } : {}),
        ...(m.waiting ? { waiting: m.waiting } : {}),
        ...(m.delivered ? { delivered: m.delivered } : {}),
        ...(m.openTask ? { openTask: m.openTask } : {}),
        ...(m.leaving ? { leaving: true } : {}),
        lastOutput: m.lastOutputAt
          ? new Date(
              Math.floor(m.lastOutputAt / LAST_OUTPUT_SLICE_MS) * LAST_OUTPUT_SLICE_MS,
            ).toISOString()
          : null,
      },
    ]),
  );
  const messages = team.messages ? lastMessages(team.messages(now), now) : undefined;
  const coordinatorPermissions = team.izinler?.() ?? [];
  const coordinatorModels = team.coordinatorModels?.();
  const content = JSON.stringify({
    members: memberEntries,
    messages: messages,
    coordinatorPermissions: coordinatorPermissions,
    coordinatorModels: coordinatorModels,
  });
  if (
    lastActivity &&
    lastActivity.content === content &&
    now - lastActivity.time < ACTIVITY_LIVE_MS
  )
    return false;
  setTeamActivity(db, {
    updated: new Date(now).toISOString(),
    ...(messages ? { messages: messages } : {}),
    ...(coordinatorPermissions.length ? { coordinatorPermissions: coordinatorPermissions } : {}),
    ...(coordinatorModels ? { coordinatorModels: coordinatorModels } : {}),
    members: memberEntries,
  });
  lastActivity = { content: content, time: now };
  return true;
}

/** Test yardımcısı: değişiklik belleğini sıfırlar. */
export function resetTeamActivity(): void {
  lastActivity = null;
}

export function queueTick(db: Db, team: TeamLike, now = Date.now()): QueueTickResult {
  writeTeamActivity(db, team, now);
  const members = team.snapshot();

  const running = runningQueueItem(db);
  if (running) {
    const started = running.startedAt ? Date.parse(running.startedAt) : now;
    if (now - started > TIMEOUT_MS) {
      finishQueueItem(
        db,
        running.id,
        "takildi",
        "Timed out: not closed within 2 hours.",
        new Date(now),
      );
      return { kind: "zaman_asimi", no: running.no };
    }
    return { kind: "yok" };
  }

  if (!getAutoRun(db)) return { kind: "yok" };
  const coordinator = members.find((m) => m.id === COORDINATOR_ID);
  if (!coordinator?.open || coordinator.busy) return { kind: "yok" };
  // SDK oturumu `busy` ile, terminaller sessizlik süresiyle boşta sayılır; bekleyen üye boşta değildir.
  if (members.some((m) => m.open && (m.waiting || (m.busy ?? now - m.lastOutputAt < QUIET_MS)))) {
    return { kind: "yok" };
  }

  const next = nextQueueItem(db);
  if (!next) return { kind: "yok" };
  // Projeli görev o projenin koordinatör oturumunda yürür; ekibin yanıtı da oraya döner.
  if (!team.submit(COORDINATOR_ID, queueMessage(next), next.projectId)) return { kind: "yok" };
  startQueueItem(db, next.id, new Date(now));
  return { kind: "basladi", no: next.no };
}
