// Projeyi Workspace'ten kaldırır (2026-10-19): projects satırı ve ona bağlı her satır tek işlemde silinir.
// Bağlar: tasks (FK, alt tabloları ile), proje kimliği ya da slug'ı tutan serbest sütunlar.
import { eq, inArray } from "drizzle-orm";
import type { Db } from "./client";
import {
  approvals,
  chatMessages,
  memoryProposals,
  approvalCards,
  projects,
  queueItems,
  questions,
  reminders,
  chatItems,
  taskCommands,
  taskEvents,
  tasks,
} from "./schema";

/** Tablo adı → silinen satır sayısı; proje yoksa null. */
export type ProjectRemovalResult = Record<string, number>;

export function projectRemove(db: Db, slug: string): ProjectRemovalResult | null {
  const p = db.select().from(projects).where(eq(projects.slug, slug)).get();
  if (!p) return null;
  return db.transaction((tx) => {
    const result: ProjectRemovalResult = {};
    const say = (name: string, r: { changes: number }) => {
      if (r.changes) result[name] = r.changes;
    };
    const taskIds = tx
      .select({ id: tasks.id })
      .from(tasks)
      .where(eq(tasks.projectId, p.id))
      .all()
      .map((t) => t.id);
    if (taskIds.length) {
      say("task_events", tx.delete(taskEvents).where(inArray(taskEvents.taskId, taskIds)).run());
      say("approvals", tx.delete(approvals).where(inArray(approvals.taskId, taskIds)).run());
      say("questions", tx.delete(questions).where(inArray(questions.taskId, taskIds)).run());
      say(
        "memory_proposals",
        tx.delete(memoryProposals).where(inArray(memoryProposals.taskId, taskIds)).run(),
      );
      say(
        "task_commands",
        tx.delete(taskCommands).where(inArray(taskCommands.taskId, taskIds)).run(),
      );
      say("tasks", tx.delete(tasks).where(eq(tasks.projectId, p.id)).run());
    }
    // Serbest sütunlar kimi yerde kimlik, kimi yerde slug tutar: ikisi de silinir.
    const who = [p.id, p.slug];
    say("queue_items", tx.delete(queueItems).where(inArray(queueItems.projectId, who)).run());
    say("reminders", tx.delete(reminders).where(inArray(reminders.projectId, who)).run());
    say("chat_messages", tx.delete(chatMessages).where(inArray(chatMessages.projectId, who)).run());
    say("sohbet_ogeleri", tx.delete(chatItems).where(inArray(chatItems.project, who)).run());
    say("onay_kartlari", tx.delete(approvalCards).where(inArray(approvalCards.project, who)).run());
    say("projects", tx.delete(projects).where(eq(projects.id, p.id)).run());
    return result;
  });
}
