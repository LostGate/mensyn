// "Arkada ne var" penceresi: oturum kaydından çalışanın süren arka plan komutları (komutun kendisi,
// çıktı dosyası, yönlendirme hedefi); bildirimi gelen komut ve bayat kayıt listeden düşer.
import { describe, expect, it } from "vitest";
import { BACKGROUND_STALE_MS, COMMAND_MAX, backgroundCommands, sessionSummary } from "./activity";

const T0 = Date.parse("2026-12-03T01:00:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const j = (o: object) => JSON.stringify(o);
const call = (s: number, id: string, input: object) =>
  j({
    type: "assistant",
    timestamp: at(s),
    message: { content: [{ type: "tool_use", id, name: "Bash", input }], stop_reason: "tool_use" },
  });
const result = (s: number, id: string, text: string) =>
  j({
    type: "user",
    timestamp: at(s),
    message: {
      content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }],
    },
  });
const arka = (bid: string, path: string) =>
  `Command running in background with ID: ${bid}. Output is being written to: ${path}. You will be notified when it completes`;

describe("arkaKomutlari", () => {
  it("süren komutlar komutu ve çıktı yoluyla, en eski önce; biten ve bayat olan yok", () => {
    const long = `npx vitest run ${"x".repeat(COMMAND_MAX + 50)}`;
    const lines = [
      call(1, "t1", {
        command: "nazik calistir -- npm test > C:/w/test.log 2>&1",
        description: "Run full tests",
        run_in_background: true,
      }),
      result(2, "t1", arka("baaa", "C:\\T\\tasks\\baaa.output")),
      call(3, "t2", { command: "npm run dev", run_in_background: true }),
      result(4, "t2", arka("bbbb", "C:\\T\\tasks\\bbbb.output")),
      call(5, "t3", { command: long, run_in_background: true }),
      result(6, "t3", arka("bccc", "C:\\T\\tasks\\bccc.output")),
      j({
        type: "user",
        timestamp: at(7),
        message: {
          content:
            "<task-notification>\n<task-id>bbbb</task-id>\n<status>completed</status>\n</task-notification>",
        },
      }),
    ];
    const summary = sessionSummary(lines);
    const list = backgroundCommands(summary, T0 + 60_000);
    expect(list.map((k) => k.id)).toEqual(["baaa", "bccc"]);
    expect(list[0]).toEqual({
      id: "baaa",
      name: "Run full tests",
      command: "nazik calistir -- npm test > C:/w/test.log 2>&1",
      output: "C:\\T\\tasks\\baaa.output",
      targets: ["C:/w/test.log"],
      time: at(2),
    });
    expect(list[1]!.command).toHaveLength(COMMAND_MAX);
    expect(backgroundCommands(summary, T0 + BACKGROUND_STALE_MS + 10_000)).toEqual([]);
    expect(backgroundCommands(null, T0)).toEqual([]);
  });

  it("TaskStop ile durdurulan komut listeden düşer (bitiş bildirimi gelmez)", () => {
    const lines = [
      call(1, "t1", { command: "npm run dev", run_in_background: true }),
      result(2, "t1", arka("bddd", "C:\\T\\tasks\\bddd.output")),
      call(3, "t2", { command: "node uzun.js", run_in_background: true }),
      result(4, "t2", arka("beee", "C:\\T\\tasks\\beee.output")),
      j({
        type: "assistant",
        timestamp: at(5),
        message: {
          content: [{ type: "tool_use", id: "t3", name: "TaskStop", input: { task_id: "bddd" } }],
          stop_reason: "tool_use",
        },
      }),
      result(
        6,
        "t3",
        '{"message":"Successfully stopped task: bddd (npm run dev)","task_id":"bddd"}',
      ),
    ];
    expect(backgroundCommands(sessionSummary(lines), T0 + 60_000).map((k) => k.id)).toEqual([
      "beee",
    ]);
  });
});
