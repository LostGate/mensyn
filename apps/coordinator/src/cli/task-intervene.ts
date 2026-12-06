// Arayüz (M5/M6) gelene kadar görev müdahalesi için komut satırı aracı.
// Kullanım: npm run gorev -w apps/coordinator -- devam <görev-id-öneki> [hedef-durum]
// Geçişler durum makinesinden geçer; koordinatör bir sonraki tikte görevi sürdürür.
import { like } from "drizzle-orm";
import { openDatabase, tasks, type Task } from "@workspace/db";
import { TASK_STATUSES, type TaskStatus } from "@workspace/shared";
import { canTransition } from "../core/state-machine";
import { transitionTask } from "../db/tasks";
import { loadEnv } from "../env";
import { pickText, uiLanguage } from "../ui-language";

function resumeTarget(task: Task): TaskStatus {
  if (task.plan?.length && task.worktreePath) return "yurutme";
  if (task.plan?.length) return "kuyruk";
  return "netlestirme";
}

const [command, prefix, target] = process.argv.slice(2);
if (command !== "devam" || !prefix) {
  console.error("usage: gorev devam <task-id-prefix> [target-status]");
  process.exit(1);
}

const env = loadEnv();
const { db, sqlite } = openDatabase({ path: env.DB_PATH });
try {
  const matches = db
    .select()
    .from(tasks)
    .where(like(tasks.id, `${prefix}%`))
    .all();
  if (matches.length !== 1) {
    console.error(`${matches.length} tasks match "${prefix}"; exactly one match is required.`);
    process.exit(1);
  }
  const task = matches[0]!;
  const to = (target as TaskStatus | undefined) ?? resumeTarget(task);
  if (!TASK_STATUSES.includes(to)) {
    console.error(`Unknown status: ${to}`);
    process.exit(1);
  }
  if (!canTransition(task.status, to)) {
    console.error(`Invalid transition: ${task.status} → ${to}`);
    process.exit(1);
  }
  transitionTask(db, task, to, {
    role: "director",
    message: pickText(uiLanguage(db), {
      en: `The director resumed the task (${task.status} → ${to})`,
      tr: `Direktör görevi sürdürdü (${task.status} → ${to})`,
    }),
    patch: { error: null },
  });
  console.log(`${task.title || task.id}: ${task.status} → ${to}`);
} finally {
  sqlite.close();
}
