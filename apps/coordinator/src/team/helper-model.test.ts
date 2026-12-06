import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { memberAction } from "./activity";
import { EventRecord, hookStatus } from "./event-hook";
import { HelperModelFinder, helperModel } from "./helper-model";

const T0 = Date.parse("2026-11-11T12:00:00Z");
const line = (o: Record<string, unknown>) => `${JSON.stringify(o)}\n`;

/** Ana oturum kaydı + subagents klasörü (Claude Code düzeni). */
function session() {
  const dir = mkdtempSync(join(tmpdir(), "ymodel-"));
  const path = join(dir, "s1.jsonl");
  writeFileSync(path, "");
  const sub = join(dir, "s1", "subagents");
  mkdirSync(sub, { recursive: true });
  const agent = (id: string, meta: Record<string, unknown>, model?: string) => {
    writeFileSync(join(sub, `agent-${id}.meta.json`), JSON.stringify(meta));
    writeFileSync(
      join(sub, `agent-${id}.jsonl`),
      line({ type: "user", agentId: id, message: { role: "user", content: "x" } }) +
        (model ? line({ type: "assistant", message: { model, role: "assistant" } }) : ""),
    );
  };
  return { yol: path, alt: sub, ajan: agent };
}

describe("yardımcı modeli", () => {
  it("meta.json'daki model, yoksa jsonl'in ilk asistan kaydı", () => {
    const { yol: path, ajan: agent } = session();
    agent("a1", { agentType: "Plan", model: "fable" });
    agent("a2", { agentType: "general-purpose" }, "claude-fable-5-1");
    agent("a3", { agentType: "Explore", model: "sonnet" }, "claude-sonnet-5");
    agent("a4", { agentType: "general-purpose", model: "inherit" }, "claude-opus-5-5");
    agent("a5", { agentType: "general-purpose" });
    expect(helperModel(path, "a1")).toBe("fable");
    expect(helperModel(path, "a2")).toBe("claude-fable-5-1");
    expect(helperModel(path, "a3")).toBe("sonnet");
    expect(helperModel(path, "a4")).toBe("claude-opus-5-5");
    expect(helperModel(path, "a5")).toBeNull();
    expect(helperModel(path, "yok")).toBeNull();
  });

  it("model henüz yazılmadıysa sonra yeniden bakılır, bulununca önbellekte kalır", () => {
    const { yol: path, alt: sub, ajan: agent } = session();
    agent("a1", { agentType: "Plan" });
    const b = new HelperModelFinder();
    expect(b.isFable(path, "a1")).toBe(false);
    appendFileSync(
      join(sub, "agent-a1.jsonl"),
      line({ type: "assistant", message: { model: "claude-fable-5-1" } }),
    );
    expect(b.isFable(path, "a1")).toBe(true);
    expect(b.isFable(null, "a1")).toBe(true);
    expect(b.isFable(null, "a9")).toBe(false);
  });

  it("Fable yardımcısı normal sayıya girmez, ayrı sayılır ve adıyla yazılır", () => {
    const { yol: path, ajan: agent } = session();
    agent("a1", { model: "sonnet" });
    agent("a2", { model: "sonnet" });
    agent("f1", { model: "fable" });
    const eventPath = join(mkdtempSync(join(tmpdir(), "yolay-")), "calisan1.olaylar.ndjson");
    writeFileSync(eventPath, line({ o: "SessionStart", sid: "s1", ts: T0 }));
    for (const id of ["a1", "a2", "f1"])
      appendFileSync(eventPath, line({ o: "SubagentStart", sid: "s1", id, ts: T0 + 100 }));
    const b = new HelperModelFinder();
    const hook = hookStatus(
      new EventRecord(eventPath).oku(),
      "s1",
      null,
      undefined,
      T0 + 1000,
      (id) => b.isFable(path, id),
    );
    expect(hook).toMatchObject({ helpers: 2, fableHelpers: 1 });
    const open = { open: true, approvalTime: null };
    expect(memberAction(null, { ...open, ...hook }, T0 + 1000)).toMatchObject({
      kind: "bekliyor",
      detail: "2 subagents, Fable",
    });
    expect(memberAction(null, { ...open, helpers: 0, fableHelpers: 1 }, T0)).toMatchObject({
      kind: "bekliyor",
      detail: "Fable",
    });
    // Model çözücü verilmezse eski davranış: hepsi normal yardımcı.
    expect(
      hookStatus(new EventRecord(eventPath).oku(), "s1", null, undefined, T0 + 1000),
    ).toMatchObject({ helpers: 3, fableHelpers: 0 });
  });
});
