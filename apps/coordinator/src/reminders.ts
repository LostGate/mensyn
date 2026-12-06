// Hatırlatıcılar ve tekrarlayan işler: zamanı gelen hatırlatma sohbete (ve telefona) düşer;
// "gorev" türü zamanı gelince ekibe görev açar. Tekrarlayanlar bir sonraki zamana kurulur.
import { and, asc, eq, lte } from "drizzle-orm";
import { chatMessages, projects, reminders, type Db } from "@workspace/db";
import { nextOccurrence, type RepeatRule } from "@workspace/shared";
import { createTaskFromChat } from "./chat/tools";
import { pickText, uiLanguage } from "./ui-language";

export interface ReminderRun {
  id: string;
  kind: string;
  taskId: string | null;
}

export function runDueReminders(db: Db, now = new Date()): ReminderRun[] {
  const due = db
    .select()
    .from(reminders)
    .where(and(eq(reminders.active, true), lte(reminders.nextAt, now.toISOString())))
    .orderBy(asc(reminders.nextAt))
    .all();
  const runs: ReminderRun[] = [];
  const lang = uiLanguage(db);
  for (const r of due) {
    let taskId: string | null = null;
    if (r.kind === "gorev") {
      const project =
        (r.projectId && db.select().from(projects).where(eq(projects.id, r.projectId)).get()) ||
        db
          .select()
          .from(projects)
          .where(eq(projects.category, "aktif"))
          .orderBy(asc(projects.priority))
          .get();
      if (project) {
        taskId = createTaskFromChat(db, r.text, project.id);
        db.insert(chatMessages)
          .values({
            role: "bildirim",
            status: "tamam",
            content: pickText(lang, {
              en: `Reminder: recurring task opened — ${r.text.slice(0, 120)}`,
              tr: `Hatırlatma: tekrarlayan görev açıldı — ${r.text.slice(0, 120)}`,
            }),
            actions: [{ kind: "gorev", taskId }],
          })
          .run();
      }
    } else {
      db.insert(chatMessages)
        .values({
          role: "bildirim",
          status: "tamam",
          content: pickText(lang, { en: `Reminder: ${r.text}`, tr: `Hatırlatma: ${r.text}` }),
          actions: [],
        })
        .run();
    }
    // Uzun kesintiden sonra kaçırılan tekrarlar tek tek çalıştırılmaz: bir sonraki zamana kurulur.
    const next = nextOccurrence({ rule: r.rule as RepeatRule, day: r.day, time: r.time }, now);
    db.update(reminders)
      .set({ lastRunAt: now.toISOString(), ...(next ? { nextAt: next } : { active: false }) })
      .where(eq(reminders.id, r.id))
      .run();
    runs.push({ id: r.id, kind: r.kind, taskId });
  }
  return runs;
}
