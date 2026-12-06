// Kuyruk görünümü için saf yardımcılar (istemci ve sunucu). DB'ye dokunmaz.
import type { QueueItem, TeamActivity } from "@workspace/db";

export interface QueueGroups {
  running: QueueItem[];
  waiting: QueueItem[];
  approval: QueueItem[];
  stuck: QueueItem[];
  done: QueueItem[];
}

const byPosition = (a: QueueItem, b: QueueItem) => a.position - b.position || a.no - b.no;
const byFinished = (a: QueueItem, b: QueueItem) =>
  (b.finishedAt ?? "").localeCompare(a.finishedAt ?? "") || b.no - a.no;

/** Durumlara göre gruplar; iptaller gösterilmez. Bekleyenler sırayla, kapananlar en yeni üstte. */
export function groupQueue(items: QueueItem[]): QueueGroups {
  const of = (s: QueueItem["status"]) => items.filter((i) => i.status === s);
  return {
    running: of("suruyor").sort(byPosition),
    waiting: of("bekliyor").sort(byPosition),
    approval: of("onay_bekliyor").sort(byFinished),
    stuck: of("takildi").sort(byFinished),
    done: of("bitti").sort(byFinished),
  };
}

/**
 * Sürükle-bırak: `ordered` (bekleyenler, sıralı) içinde `id`'li görev `toIndex`'e taşınınca alacağı
 * yeni konum. Komşuların ortası; uçlarda ±1. Konum değişmiyorsa null.
 */
export function positionForMove(ordered: QueueItem[], id: string, toIndex: number): number | null {
  const from = ordered.findIndex((i) => i.id === id);
  if (from < 0) return null;
  const rest = ordered.filter((i) => i.id !== id);
  const index = Math.max(0, Math.min(toIndex, rest.length));
  if (index === from) return null;
  const prev = rest[index - 1];
  const next = rest[index];
  if (prev && next) return (prev.position + next.position) / 2;
  if (next) return next.position - 1;
  if (prev) return prev.position + 1;
  return null;
}

export type MemberState = "calisiyor" | "bosta" | "kapali" | "bilinmiyor";

/** Etkinlik kaydı bu süreden eskiyse (dağıtıcı yazmıyorsa) durum bilinmez. */
export const TEAM_STALE_MS = 30_000;

export function memberState(
  activity: TeamActivity | null,
  id: string,
  now = Date.now(),
): MemberState {
  if (!activity || now - new Date(activity.updated).getTime() > TEAM_STALE_MS) {
    return "bilinmiyor";
  }
  const m = activity.members[id];
  if (!m || !m.open) return "kapali";
  return m.running ? "calisiyor" : "bosta";
}
