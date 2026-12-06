import { describe, expect, it } from "vitest";
import type { OnceOptions, OnceResult } from "./cli-process";
import { cliText } from "./cli-text";

const result = (text: string): OnceResult => ({
  text,
  sessionId: null,
  model: null,
  result: { type: "result", subtype: "success", is_error: false, num_turns: 1, usage: {} },
});

describe("cliText", () => {
  it("araçsız, ayarsız, düşünmesiz ve oturumsuz çağırır", async () => {
    let seen: OnceOptions | undefined;
    const signal = new AbortController().signal;
    const text = await cliText(
      {
        model: "m",
        systemPrompt: "S",
        prompt: "P",
        env: { A: "1" },
        name: "ad",
        abortSignal: signal,
      },
      async (o) => {
        seen = o;
        return result("yanıt");
      },
    );
    expect(text).toBe("yanıt");
    expect(seen).toMatchObject({
      model: "m",
      systemPrompt: "S",
      prompt: "P",
      env: { A: "1" },
      name: "ad",
      tools: [],
      settingSources: [],
      thinkingOff: true,
    });
    expect(seen?.abortSignal).toBe(signal);
    expect(seen?.persistSession).toBeUndefined();
  });

  it("sistem istemi verilmezse Claude Code'unki kalır; düşünme ve tur sınırı isteğe bağlı", async () => {
    let seen: OnceOptions | undefined;
    await cliText({ model: "m", prompt: "P", env: {}, thinking: true, maxTurns: 1 }, async (o) => {
      seen = o;
      return result("");
    });
    expect(seen && "systemPrompt" in seen).toBe(false);
    expect(seen?.thinkingOff).toBe(false);
    expect(seen?.maxTurns).toBe(1);
  });
});
