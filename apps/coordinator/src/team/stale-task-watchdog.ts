// Bayat iş bekçisi (2026-12-03): sahibi boştayken 3 saat ilerleme göstermeyen açık işi yarıda kapatır
// (kural: @workspace/shared bayat-is.ts), nedeni deftere yazar ve işi veren koordinatöre tek satır
// bildirir. Kapanan iş İşler panelinden düşer (yarida görünmez); sahibi `is ara | is teslim` yazarsa
// yeniden açılır (is-defteri.ts durumYaz).
import { type StaleMember, staleTasks, roleLabel, durationText } from "@workspace/shared";
import { type TaskRecord, closeStaleTasks, readLedger } from "./task-ledger";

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
  /** İşi veren koordinatörün oturumuna tek satır. */
  notify: (task: TaskRecord, text: string) => void;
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
  const candidates = staleTasks(readLedger(b.stateDir).tasks, memberEntries, b.heavyRoles(), now);
  if (!candidates.length) return [];
  const closing = closeStaleTasks(b.stateDir, candidates, now);
  for (const task of closing) {
    const a = candidates.find((x) => x.no === task.no)!;
    b.notify(task, staleNotification(task, a.idleMs));
  }
  return closing;
}
