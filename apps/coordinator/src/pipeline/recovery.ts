// Yeniden başlatmada kaldığı yerden devam (PLAN 7 ve 9.4 "Dayanıklılık", M7).
// Tüm durum SQLite'ta: açılışta yalnızca süreç içi kalıntılar temizlenir; görevleri döngü sürdürür
// (yürütme/KG tamamlanan son adımdan, teslim paketi baştan, karar verilmişse karar uygulanır).
import { inArray, ne } from "drizzle-orm";
import { roleStatus, tasks } from "@workspace/db";
import type { TaskStatus } from "@workspace/shared";
import { logEvent } from "../db/tasks";
import type { Context } from "./context";

/** Önceki süreçten kalıp yeniden ele alınacak durumlar. */
const RESUMABLE: TaskStatus[] = ["netlestirme", "planlama", "yurutme", "kalite_kontrol", "teslim"];

export interface RecoveryReport {
  rolesReset: number;
  resumed: { id: string; status: TaskStatus }[];
}

export function recoverOnStartup(ctx: Context): RecoveryReport {
  const { db } = ctx;
  // Önceki süreçte "çalışıyor/bekliyor" kalan roller: o çağrılar artık yok.
  const reset = db
    .update(roleStatus)
    .set({ status: "bosta", taskId: null, currentStep: null, startedAt: null })
    .where(ne(roleStatus.status, "erisilemez"))
    .run();

  const resumed = db
    .select({ id: tasks.id, status: tasks.status })
    .from(tasks)
    .where(inArray(tasks.status, RESUMABLE))
    .all();
  for (const t of resumed) {
    logEvent(db, t.id, "not", "Service restarted; resuming the task where it left off", {
      role: "coordinator",
    });
  }
  return { rolesReset: reset.changes, resumed };
}
