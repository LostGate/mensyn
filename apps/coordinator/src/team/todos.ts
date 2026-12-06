// Koordinatörün yapılacaklar listesi (saf): TaskCreate/TaskUpdate ya da TodoWrite çağrılarından
// sohbetin üstünde görünen kompakt liste. Claude Code sürümüne göre biri gelir; ikisi de desteklenir.
import type { ChatTodo } from "@workspace/shared";

type Status = ChatTodo["status"];

const STATUS: Record<string, Status> = {
  pending: "bekliyor",
  in_progress: "suruyor",
  completed: "bitti",
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** TodoWrite: liste her çağrıda baştan yazılır. */
export function todoWrite(input: Record<string, unknown>): ChatTodo[] | null {
  if (!Array.isArray(input.todos)) return null;
  return input.todos.flatMap((t: Record<string, unknown>, i) => {
    const text = str(t?.content);
    if (!text) return [];
    const active = str(t.activeForm);
    return [
      {
        id: String(i + 1),
        text: text,
        ...(active ? { activeText: active } : {}),
        status: STATUS[str(t.status)] ?? "bekliyor",
      },
    ];
  });
}

/** TaskCreate sonucundaki kimlik: "Task #3 created successfully: …" ya da JSON { task: { id } }. */
export function createdTaskId(result: string): string | null {
  const m = /Task #(\S+?) created/i.exec(result);
  if (m) return m[1]!;
  try {
    const id = (JSON.parse(result) as { task?: { id?: unknown } }).task?.id;
    return typeof id === "string" || typeof id === "number" ? String(id) : null;
  } catch {
    return null;
  }
}

/**
 * TaskCreate: yeni madde sona eklenir. Önceki liste tamamen bittiyse yeni iş başlamıştır: eski
 * maddeler atılır.
 */
export function addTask(
  list: ChatTodo[],
  input: Record<string, unknown>,
  id: string,
): ChatTodo[] {
  const text = str(input.subject);
  if (!text) return list;
  const active = str(input.activeForm);
  const base = list.length && list.every((y) => y.status === "bitti") ? [] : list;
  return [
    ...base.filter((y) => y.id !== id),
    { id, text: text, ...(active ? { activeText: active } : {}), status: "bekliyor" },
  ];
}

/** TaskUpdate: durum, başlık ya da sürerken metni değişir; "deleted" maddeyi kaldırır. */
export function updateTask(
  list: ChatTodo[],
  input: Record<string, unknown>,
): ChatTodo[] {
  const id = str(input.taskId) || (typeof input.taskId === "number" ? String(input.taskId) : "");
  if (!id || !list.some((y) => y.id === id)) return list;
  if (input.status === "deleted") return list.filter((y) => y.id !== id);
  return list.map((y) => {
    if (y.id !== id) return y;
    const status = STATUS[str(input.status)] ?? y.status;
    const text = str(input.subject) || y.text;
    const active = str(input.activeForm) || y.activeText;
    return { id, text: text, ...(active ? { activeText: active } : {}), status: status };
  });
}

/** Listeyi değiştiren araçlar (sohbette araç satırı olarak görünmezler). */
export const TODO_TOOLS = new Set([
  "TodoWrite",
  "TaskCreate",
  "TaskUpdate",
  "TaskList",
  "TaskGet",
]);

/**
 * Sonuçlanan bir araç çağrısını listeye uygular; liste değişmediyse null. Hatalı sonuç uygulanmaz.
 */
export function applyTool(
  list: ChatTodo[],
  name: string,
  input: Record<string, unknown>,
  result: string,
  error: boolean,
): ChatTodo[] | null {
  if (error) return null;
  let fresh: ChatTodo[] | null = null;
  if (name === "TodoWrite") fresh = todoWrite(input);
  else if (name === "TaskCreate") {
    const id = createdTaskId(result);
    if (id) fresh = addTask(list, input, id);
  } else if (name === "TaskUpdate") fresh = updateTask(list, input);
  if (!fresh) return null;
  return JSON.stringify(fresh) === JSON.stringify(list) ? null : fresh;
}
