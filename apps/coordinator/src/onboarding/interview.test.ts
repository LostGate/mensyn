import { describe, expect, it, vi } from "vitest";
import { isOnboardingRequest, onboardingPath, splitProfileReply } from "@workspace/shared";
import { interviewPrompt, interviewSystemPrompt, onboardingConnection } from "./interview";

function fakeWs() {
  const sent: unknown[] = [];
  let handler: ((d: string) => void) | null = null;
  return {
    sent,
    ws: {
      OPEN: 1,
      readyState: 1,
      send: (s: string) => sent.push(JSON.parse(s)),
      on: (_: string, h: (d: string) => void) => {
        handler = h;
      },
    },
    emit: (m: unknown) => handler!(JSON.stringify(m)),
  };
}

const turn = (history: { role: "user" | "assistant"; text: string }[], extra = {}) => ({
  t: "turn",
  lang: "en",
  answers: "Name: Ada",
  existingProfile: "",
  history,
  ...extra,
});

describe("onboarding interview", () => {
  it("uses the chat path with its own mode", () => {
    expect(onboardingPath()).toBe("/sohbet?kip=onboarding");
    expect(isOnboardingRequest("/sohbet?kip=onboarding")).toBe(true);
    expect(isOnboardingRequest("/sohbet")).toBe(false);
    expect(isOnboardingRequest("/ses?kip=onboarding")).toBe(false);
  });

  it("splits the profile block from the closing text", () => {
    expect(splitProfileReply("Done!\n<profile>\n# P\n</profile>")).toEqual({
      text: "Done!",
      profile: "# P",
    });
    expect(splitProfileReply("Hi?")).toEqual({ text: "Hi?", profile: null });
  });

  it("tells the model to file the owner's own words into the profile", () => {
    for (const lang of ["en", "tr"] as const) {
      const sys = interviewSystemPrompt(lang);
      expect(sys).toContain("(in their own words)");
      expect(sys).toContain("never drop a fact from free text");
    }
  });

  it("forces the profile after the user-turn limit or skip", () => {
    const u = { role: "user" as const, text: "x" };
    const a = { role: "assistant" as const, text: "q" };
    const p = (h: (typeof u | typeof a)[], f = {}) =>
      interviewPrompt(turn(h, f) as never, "2026-12-04");
    expect(p([a, u])).toContain("next message");
    expect(p([a, u, a, u, a, u])).toContain("Now finish");
    expect(p([a], { finish: true })).toContain("Now finish");
  });

  it("answers each turn with reply text and profile", async () => {
    const f = fakeWs();
    const model = vi.fn().mockResolvedValue("Thanks!\n<profile># Ada</profile>");
    onboardingConnection(f.ws as never, { log: { warn: vi.fn() }, model });
    f.emit(turn([]));
    await vi.waitFor(() => expect(f.sent).toHaveLength(1));
    expect(f.sent[0]).toEqual({ t: "reply", text: "Thanks!", profile: "# Ada" });
  });

  it("reports invalid messages and model failures", async () => {
    const f = fakeWs();
    onboardingConnection(f.ws as never, {
      log: { warn: vi.fn() },
      model: vi.fn().mockResolvedValue(null),
    });
    f.emit({ t: "nope" });
    f.emit(turn([]));
    await vi.waitFor(() => expect(f.sent).toHaveLength(2));
    expect(f.sent).toEqual([
      { t: "error", message: "invalid message" },
      { t: "error", message: "no answer" },
    ]);
  });
});
