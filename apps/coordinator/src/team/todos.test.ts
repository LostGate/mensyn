import { describe, expect, it } from "vitest";
import { applyTool, addTask, updateTask, createdTaskId, todoWrite } from "./todos";

describe("yapılacaklar", () => {
  it("TodoWrite listeyi baştan yazar, durumları çevirir", () => {
    expect(
      todoWrite({
        todos: [
          { content: "Oku", status: "completed", activeForm: "Okuyor" },
          { content: "Yaz", status: "in_progress", activeForm: "Yazıyor" },
          { content: "", status: "pending" },
          { content: "Test", status: "pending" },
        ],
      }),
    ).toEqual([
      { id: "1", text: "Oku", activeText: "Okuyor", status: "bitti" },
      { id: "2", text: "Yaz", activeText: "Yazıyor", status: "suruyor" },
      { id: "4", text: "Test", status: "bekliyor" },
    ]);
    expect(todoWrite({})).toBeNull();
  });

  it("TaskCreate sonucundan kimlik okunur (metin ya da JSON)", () => {
    expect(createdTaskId("Task #12 created successfully: X")).toBe("12");
    expect(createdTaskId(JSON.stringify({ task: { id: "7", subject: "X" } }))).toBe("7");
    expect(createdTaskId("hata")).toBeNull();
  });

  it("liste tamamen bittiyse yeni görev yeni liste başlatır", () => {
    const done = [{ id: "1", text: "A", status: "bitti" as const }];
    expect(addTask(done, { subject: "B" }, "2")).toEqual([
      { id: "2", text: "B", status: "bekliyor" },
    ]);
    const ongoing = [{ id: "1", text: "A", status: "suruyor" as const }];
    expect(addTask(ongoing, { subject: "B" }, "2")).toHaveLength(2);
  });

  it("TaskUpdate durumu/başlığı değiştirir, deleted kaldırır, bilinmeyen kimliği yok sayar", () => {
    const l = [
      { id: "1", text: "A", status: "bekliyor" as const },
      { id: "2", text: "B", status: "bekliyor" as const },
    ];
    expect(updateTask(l, { taskId: "1", status: "completed", subject: "A2" })[0]).toEqual({
      id: "1",
      text: "A2",
      status: "bitti",
    });
    expect(updateTask(l, { taskId: "2", status: "deleted" })).toHaveLength(1);
    expect(updateTask(l, { taskId: "9", status: "completed" })).toBe(l);
  });

  it("hatalı ya da değiştirmeyen çağrı null döner", () => {
    const l = [{ id: "1", text: "A", status: "bekliyor" as const }];
    expect(applyTool(l, "TaskUpdate", { taskId: "1", status: "completed" }, "", true)).toBeNull();
    expect(applyTool(l, "TaskUpdate", { taskId: "1", status: "pending" }, "", false)).toBeNull();
    expect(applyTool(l, "TaskList", {}, "", false)).toBeNull();
    expect(applyTool(l, "TaskUpdate", { taskId: "1", status: "completed" }, "", false)).toEqual([
      { id: "1", text: "A", status: "bitti" },
    ]);
  });
});
