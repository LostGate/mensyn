// Arka planda çalışan görevlerin kaydı (yürütme, KG, teslim kararı). Tik döngüsünü bloklamazlar.
export interface RunningTask {
  taskId: string;
  projectId: string;
  abort: AbortController;
  startedAt: number;
}

const running = new Map<string, RunningTask>();

export function isRunning(taskId: string): boolean {
  return running.has(taskId);
}

export function runningCount(): number {
  return running.size;
}

/** Çalışan işlerin görev kimlikleri. */
export function runningTaskIds(): string[] {
  return [...running.keys()];
}

export function runningForProject(projectId: string): number {
  let n = 0;
  for (const r of running.values()) if (r.projectId === projectId) n++;
  return n;
}

/** Süren işi durdurur (Duraklat, Yönlendir, İptal). Durdurulan işin hatası "engellendi" sayılmaz. */
export function abortTask(taskId: string): boolean {
  const r = running.get(taskId);
  if (!r) return false;
  r.abort.abort();
  return true;
}

/** İş kayıttan düşene kadar bekler (ör. iptalde worktree silinmeden önce). */
export async function waitUntilStopped(taskId: string, timeoutMs = 15_000): Promise<boolean> {
  const started = Date.now();
  while (running.has(taskId)) {
    if (Date.now() - started > timeoutMs) return false;
    await new Promise((r) => setTimeout(r, 200));
  }
  return true;
}

/**
 * İşi başlatır; bitince kayıttan düşer. Hatalar `onError` ile ele alınır, asla dışarı sızmaz.
 * Direktör işi bilerek durdurduysa (abort) ortaya çıkan hata yok sayılır.
 */
export function launch(
  taskId: string,
  projectId: string,
  work: (abort: AbortController) => Promise<void>,
  onError: (error: unknown) => void,
): void {
  if (running.has(taskId)) return;
  const abort = new AbortController();
  running.set(taskId, { taskId, projectId, abort, startedAt: Date.now() });
  work(abort)
    .catch((error: unknown) => {
      if (!abort.signal.aborted) onError(error);
    })
    .finally(() => {
      running.delete(taskId);
    });
}
