// Bayat iş bekçisi (2026-12-03): sahibi boştayken 3 saat ilerleme göstermeyen açık işi yarıda kapatır
// (kural: @workspace/shared bayat-is.ts), nedeni deftere yazar ve işi veren koordinatöre tek satır
// bildirir. 15 dk boşta kalan açık iş ise kapatılmadan, bir kez işi veren koordinatöre ve genel
// koordinatöre haber verilir (2026-12-11); görevin dalı main'e girmişse haber "bitmiş görünüyor, kapat?"
// olur (merged-open-task.ts). Kapanan iş İşler panelinden düşer (yarida görünmez); sahibi `is ara | is teslim` yazarsa
// yeniden açılır (is-defteri.ts durumYaz).
import {
  type StaleMember,
  IDLE_TASK_NOTICE_MS,
  staleTasks,
  roleLabel,
  durationText,
} from "@workspace/shared";
import { type TaskRecord, closeStaleTasks, readLedger } from "./task-ledger";
import { type MergedBranch, mergedNotification } from "./merged-open-task";

/** Bekçinin gördüğü üye (terminal sunucusu anlık görüntüsünün alt kümesi). */
export interface WatcherMember {
  id: string;
  open: boolean;
  lastOutputAt: number;
  busy?: boolean;
  action?: { kind: string };
  yapilacak?: { zaman: string };
}

export interface StaleWatcherDependency {
  stateDir: string;
  /** Terminal sunucusuna bağlı mı (değilse üye durumu bilinmez; tik atlanır). */
  bagli: () => boolean;
  members: () => readonly WatcherMember[];
  /** Ağır işi (sürüyor ya da sırada) olan roller. */
  heavyRoles: () => ReadonlySet<string>;
  /**
   * İşi veren koordinatörün oturumuna tek satır; `silent`: bilgi (kapanış), değilse dikkat ister.
   * `general`: genel koordinatöre de gider (boşta bildirimi; işi veren genelse bir kez).
   */
  notify: (task: TaskRecord, text: string, silent: boolean, general?: boolean) => void;
  /** Boştaki açık görevin dalı main'e girmiş mi (merged-open-task.ts); verilmezse bakılmaz. */
  merged?: (task: TaskRecord) => MergedBranch | null;
  /**
   * Boşta bildirimi yapılmış iş no → o anki son ilerleme (aynı boşluk bir kez bildirilir; ilerleme
   * olup yeniden boşa düşerse tekrar). Verilmezse boşta bildirimi yapılmaz.
   */
  idleNotified?: Map<number, number>;
  now?: () => number;
  /** Çıktı varken "çalışıyor" sayılma süresi (queue-dispatcher WORKING_MS). */
  workMs: number;
}

export function staleNotification(task: TaskRecord, idleMs: number): string {
  const topic = task.title ?? task.topic;
  return (
    `[#${task.no}] ${roleLabel(task.role)}${topic ? ` · ${topic}` : ""}: idle for ${durationText(idleMs)}, no progress; ` +
    `task closed midway by itself (reopens if its owner runs task progress/submit).`
  );
}

export function idleNotification(task: TaskRecord, idleMs: number): string {
  const topic = task.title ?? task.topic;
  return (
    `[#${task.no}] ${roleLabel(task.role)}${topic ? ` · ${topic}` : ""}: has an open task but has been idle for ` +
    `${durationText(idleMs)} with no progress (session may have been reset or the turn ended without submitting). ` +
    `Check its terminal or send it a [continue] message.`
  );
}

/** Bir tik: kapanan işleri döner. */
export function staleTaskTick(b: StaleWatcherDependency): TaskRecord[] {
  if (!b.bagli()) return [];
  const now = (b.now ?? Date.now)();
  const memberEntries: Record<string, StaleMember> = {};
  for (const u of b.members()) {
    const todo = u.yapilacak ? Date.parse(u.yapilacak.zaman) : Number.NaN;
    memberEntries[u.id] = {
      calisiyor: u.busy ?? (u.open && now - u.lastOutputAt < b.workMs),
      bekliyor: u.action?.kind === "onay" || u.action?.kind === "cevap",
      sonEtkinlik: u.lastOutputAt > 0 ? u.lastOutputAt : null,
      yapilacakZamani: Number.isFinite(todo) ? todo : null,
    };
  }
  const tasks = readLedger(b.stateDir).tasks;
  const heavy = b.heavyRoles();
  const candidates = staleTasks(tasks, memberEntries, heavy, now);
  const closing = candidates.length ? closeStaleTasks(b.stateDir, candidates, now) : [];
  for (const task of closing) {
    const a = candidates.find((x) => x.no === task.no)!;
    b.notify(task, staleNotification(task, a.idleMs), true);
  }
  const notified = b.idleNotified;
  if (notified) {
    const idle = staleTasks(tasks, memberEntries, heavy, now, IDLE_TASK_NOTICE_MS);
    const idleNos = new Set(idle.map((a) => a.no));
    // Artık boşta olmayan (ilerledi, kapandı, sahibi çalışıyor) işin kaydı düşer.
    for (const no of notified.keys()) if (!idleNos.has(no)) notified.delete(no);
    for (const a of idle) {
      if (closing.some((k) => k.no === a.no) || notified.get(a.no) === a.lastProgress) continue;
      notified.set(a.no, a.lastProgress);
      const task = tasks.find((k) => k.no === a.no)!;
      let merged: MergedBranch | null = null;
      try {
        merged = b.merged?.(task) ?? null;
      } catch {
        // depo okunamadı: düz boşta bildirimi
      }
      b.notify(
        task,
        merged ? mergedNotification(task, merged, a.idleMs) : idleNotification(task, a.idleMs),
        false,
        true,
      );
    }
  }
  return closing;
}
