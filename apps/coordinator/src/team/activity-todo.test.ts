import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { JsonlQueue, sessionSummary, todoSummary } from "./activity";

const T = "2026-11-30T10:00:00.000Z";
const now = Date.parse(T);
const at = (ms: number) => new Date(now + ms).toISOString();
const call = (time: string, id: string, name: string, input: object) =>
  JSON.stringify({
    type: "assistant",
    timestamp: time,
    message: { id: `m-${id}`, content: [{ type: "tool_use", id, name, input }] },
  });
const result = (time: string, id: string, content = "ok") =>
  JSON.stringify({
    type: "user",
    timestamp: time,
    message: { content: [{ type: "tool_result", tool_use_id: id, content }] },
  });
const todo = (time: string, id: string, states: string[]) => [
  call(time, id, "TodoWrite", {
    todos: states.map((status, i) => ({
      content: `Adım ${i + 1}`,
      activeForm: `Adım ${i + 1} yapılıyor`,
      status,
    })),
  }),
  result(time, id),
];

const folder = mkdtempSync(join(tmpdir(), "yapilacak-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("çalışan yapılacaklar listesi", () => {
  it("TodoWrite son hâliyle tamamlanan/toplam ve süren madde", () => {
    const o = sessionSummary([
      ...todo(at(0), "t1", ["in_progress", "pending", "pending"]),
      ...todo(at(1000), "t2", ["completed", "in_progress", "pending"]),
    ]);
    expect(todoSummary(o)).toEqual({
      complete: 1,
      total: 3,
      ongoing: "Adım 2 yapılıyor",
      // İş kartı, koordinatör adım yazmadıysa bu maddeleri çizer (süren madde aktif biçimiyle).
      items: [
        { text: "Adım 1", status: "bitti" },
        { text: "Adım 2 yapılıyor", status: "suruyor" },
        { text: "Adım 3", status: "bekliyor" },
      ],
      time: at(1000),
    });
  });

  it("TaskCreate + TaskUpdate; hatalı sonuç uygulanmaz", () => {
    const o = sessionSummary([
      call(at(0), "c1", "TaskCreate", { subject: "İncele" }),
      result(at(0), "c1", "Task #1 created successfully: İncele"),
      call(at(1), "c2", "TaskCreate", { subject: "Yaz" }),
      result(at(1), "c2", "Task #2 created successfully: Yaz"),
      call(at(2), "u1", "TaskUpdate", { taskId: "1", status: "completed" }),
      result(at(2), "u1"),
      call(at(3), "u2", "TaskUpdate", { taskId: "2", status: "completed" }),
      JSON.stringify({
        type: "user",
        timestamp: at(3),
        message: {
          content: [{ type: "tool_result", tool_use_id: "u2", content: "x", is_error: true }],
        },
      }),
    ]);
    expect(todoSummary(o)).toMatchObject({ complete: 1, total: 2 });
  });

  it("liste yoksa özet yok", () => {
    expect(todoSummary(sessionSummary([result(at(0), "x")]))).toBeUndefined();
  });

  it("kuyruk penceresi listeyi kaçırsa da önceki liste korunur", () => {
    const path = join(folder, "a.jsonl");
    const padding = JSON.stringify({
      type: "user",
      timestamp: at(5),
      message: { content: "x".repeat(2000) },
    });
    writeFileSync(
      path,
      [...todo(at(0), "t1", ["completed", "in_progress"]), padding, ""].join("\n"),
    );
    const k = new JsonlQueue(1000);
    expect(todoSummary(k.oku(path))).toMatchObject({ complete: 1, total: 2 });
    writeFileSync(
      path,
      [...todo(at(0), "t1", ["completed", "in_progress"]), padding, padding, ""].join("\n"),
    );
    expect(todoSummary(k.oku(path))).toMatchObject({ complete: 1, total: 2 });
  });
});
