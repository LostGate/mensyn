import { describe, expect, it } from "vitest";
import {
  PREF_KEYS,
  STEPS,
  answersSummary,
  canAdvance,
  ensureProfileHeading,
  fallbackProfile,
  firstTaskIds,
  flowReducer,
  initialState,
  isNewLine,
  outlineProfile,
  presetNames,
  profileFromOutline,
  questionProgress,
  sectionOf,
  splitDatePrefix,
  type FlowAction,
  type FlowState,
} from "./flow";

const run = (s: FlowState, ...actions: FlowAction[]) => actions.reduce(flowReducer, s);
const next = { type: "next" } as const;
const back = { type: "back" } as const;

function atStep(step: FlowState["step"]): FlowState {
  return { ...initialState({ lang: "en" }), step };
}

describe("onboarding flow", () => {
  it("walks welcome and the three tour scenes, then asks the name", () => {
    let s = run(initialState({ lang: "en" }), next);
    expect(s.step).toBe("tour");
    s = run(s, next, next);
    expect([s.step, s.tourIndex]).toEqual(["tour", 2]);
    s = run(s, next);
    expect(s.step).toBe("name");
    expect(run(s, back)).toMatchObject({ step: "tour", tourIndex: 2, direction: -1 });
  });

  it("keeps existing names, drops unknown goals and placeholder names from setup", () => {
    const s = initialState({
      lang: "tr",
      ownerName: "Kullanıcı",
      teamNames: { calisan1: "Çalışan 1", calisan2: "Atlas", calisan3: "  ", calisan4: "Agent 4" },
      usageGoals: ["research", "nonsense"],
    });
    expect(s.answers.ownerName).toBe("");
    expect(s.nameFromSetup).toBe(false);
    expect(s.answers.teamNames).toMatchObject({
      calisan1: "Pixel",
      calisan2: "Atlas",
      calisan3: "Nova",
      calisan4: "Luna",
    });
    expect(s.answers.usageGoals).toEqual(["research"]);
  });

  it("marks a name given during setup so the name step confirms instead of asking", () => {
    const s = initialState({ lang: "tr", ownerName: " Ada " });
    expect(s.answers.ownerName).toBe("Ada");
    expect(s.nameFromSetup).toBe(true);
  });

  it("requires name and address before moving on", () => {
    let s = atStep("name");
    expect(run(s, next).step).toBe("name");
    s = run(s, { type: "name", ownerName: "Ada" });
    expect(canAdvance(s)).toBe(false);
    s = run(s, { type: "address", addressAs: "Ada" }, next);
    expect(s.step).toBe("goals");
  });

  it("accepts several goals or the user's own sentence instead", () => {
    let s = atStep("goals");
    expect(canAdvance(s)).toBe(false);
    s = run(s, { type: "toggle-goal", goal: "video" }, { type: "toggle-goal", goal: "design" });
    expect(s.answers.usageGoals).toEqual(["video", "design"]);
    s = run(s, { type: "toggle-goal", goal: "video" }, { type: "toggle-goal", goal: "design" });
    expect(canAdvance(s)).toBe(false);
    s = run(s, { type: "goals-note", text: "Lab notları ve deney raporları" });
    expect(canAdvance(s)).toBe(true);
  });

  it("asks preferences one by one: single choice toggles, multi choice collects, a note counts", () => {
    let s = atStep("prefs");
    s = run(
      s,
      { type: "pref", key: "tone", value: "short" },
      { type: "pref", key: "tone", value: "casual" },
    );
    expect(s.answers.prefs.tone).toEqual(["casual"]);
    s = run(s, { type: "pref", key: "tone", value: "nonsense" }, next);
    expect(s.prefIndex).toBe(1);
    s = run(
      s,
      { type: "pref-note", key: "autonomy", text: "Küçük işlerde sorma, para harcarken sor" },
      next,
    );
    expect(s.prefIndex).toBe(2);
    s = run(
      s,
      { type: "pref", key: "priority", value: "quality" },
      { type: "pref", key: "priority", value: "cost" },
    );
    expect(s.answers.prefs.priority).toEqual(["quality", "cost"]);
    s = run(s, next, { type: "pref", key: "style", value: "minimal" }, next);
    expect(s.step).toBe("about");
    expect(run(s, back)).toMatchObject({ step: "prefs", prefIndex: PREF_KEYS.length - 1 });
  });

  it("lets the free about step and the tools step pass empty", () => {
    expect(run(atStep("about"), next).step).toBe("tools");
    let s = run(atStep("tools"), { type: "tool", id: "kicad", choice: "skipped" });
    expect(s.answers.tools).toEqual({ kicad: "skipped" });
    s = run(s, { type: "tool", id: "kicad", choice: null }, next);
    expect([s.answers.tools, s.step]).toEqual([{}, "team"]);
  });

  it("blocks empty or duplicate team names", () => {
    let s = run(atStep("team"), { type: "team-name", role: "calisan2", name: "pixel" });
    expect(canAdvance(s)).toBe(false);
    s = run(s, { type: "team-preset", names: presetNames("stars") });
    expect(canAdvance(s)).toBe(true);
  });

  it("jumps back only to steps already passed and never leaves welcome or done backwards", () => {
    const s = atStep("summary");
    expect(run(s, { type: "goto", step: "prefs" })).toMatchObject({
      step: "prefs",
      prefIndex: PREF_KEYS.length - 1,
    });
    expect(run(s, { type: "goto", step: "first-task" }).step).toBe("summary");
    expect(run(s, { type: "goto", step: "welcome" }).step).toBe("summary");
    expect(run(atStep("welcome"), back).step).toBe("welcome");
    expect(run(atStep("done"), back).step).toBe("done");
    expect(run(atStep("done"), { type: "goto", step: "name" }).step).toBe("done");
  });

  it("puts every question step in one rail section and reports progress", () => {
    expect(STEPS.filter((st) => sectionOf(st) === null)).toEqual(["welcome", "tour", "done"]);
    expect(questionProgress(atStep("tour"))).toBe(0);
    expect(questionProgress(atStep("name"))).toBe(0);
    expect(questionProgress(atStep("tools"))).toBeGreaterThan(questionProgress(atStep("about")));
    expect(questionProgress(atStep("done"))).toBe(1);
  });

  it("suggests up to three first tasks from the goals, filling in general ones", () => {
    expect(firstTaskIds(["hardware", "video", "design", "software"])).toEqual([
      "bom-check",
      "video-plan",
      "moodboard",
    ]);
    expect(firstTaskIds(["research"])).toEqual(["research-brief", "weekly-plan", "workspace-tour"]);
    expect(firstTaskIds([])).toEqual(["weekly-plan", "workspace-tour"]);
  });
});

describe("answers to profile", () => {
  const answered = () => {
    const s = run(
      initialState({ lang: "en", ownerName: "Ada" }),
      { type: "address", addressAs: "Ada" },
      { type: "toggle-goal", goal: "hardware" },
      { type: "goals-note", text: "a robot arm" },
      { type: "pref", key: "priority", value: "quality" },
      { type: "pref", key: "priority", value: "cost" },
      { type: "pref-note", key: "style", text: "like Linear" },
      { type: "about", text: "Mechanical engineer, I work at night." },
      { type: "tool", id: "kicad", choice: "installed" },
      { type: "tool", id: "blender", choice: "skipped" },
    );
    return s.answers;
  };

  it("summarizes choices, own words, about text and programs for the coordinator", () => {
    const text = answersSummary(answered());
    expect(text).toContain("Will use Mensyn for: hardware");
    expect(text).toContain("Goals (in their own words): a robot arm");
    expect(text).toContain("Priorities when deciding: quality, cost");
    expect(text).toContain("Taste (in their own words): like Linear");
    expect(text).toContain("About themselves (free text): Mechanical engineer, I work at night.");
    expect(text).toContain("Programs: KiCad (ready), Blender (skipped for now)");
    expect(text).not.toContain("Communication (in their own words)");
  });

  it("writes a fallback profile that keeps the old one", () => {
    const a = answered();
    expect(fallbackProfile(a, "", "2026-12-05")).toMatch(
      /^# Ada's profile\n\n## Welcome answers\n- Name: Ada \(2026-12-05\)/,
    );
    const kept = fallbackProfile(a, "# Ada\n\n## Old\n- keep me\n", "2026-12-05");
    expect(kept.startsWith("# Ada\n\n## Old\n- keep me\n\n## Welcome answers")).toBe(true);
  });

  it("adds a heading when the model forgets one", () => {
    expect(ensureProfileHeading("## Taste\n- minimal", answered())).toBe(
      "# Ada's profile\n\n## Taste\n- minimal\n",
    );
    expect(ensureProfileHeading("# Mine\n- x", answered())).toBe("# Mine\n- x\n");
  });

  it("splits the profile into editable sections and writes the edits back", () => {
    const md =
      "# Ada's profile\nIntro line\n\n## Taste\n- 2026-12-05: minimal\n* bold\n\n## Rhythm\n- nights\n";
    const o = outlineProfile(md);
    expect(o).toEqual({
      title: "Ada's profile",
      preamble: ["Intro line"],
      sections: [
        { heading: "Taste", lines: ["2026-12-05: minimal", "bold"] },
        { heading: "Rhythm", lines: ["nights"] },
      ],
    });
    o.sections[0]!.lines[1] = "  ";
    o.sections[1]!.lines = [];
    o.sections[0]!.lines.push("warm palette");
    expect(profileFromOutline(o)).toBe(
      "# Ada's profile\n\nIntro line\n\n## Taste\n- 2026-12-05: minimal\n- warm palette\n",
    );
    expect(isNewLine(o.sections[0]!.lines[0]!, "2026-12-05")).toBe(true);
  });

  it("splits the date prefix of a profile line in its several shapes", () => {
    expect(splitDatePrefix("2026-12-05: Hitap: Ali")).toEqual(["2026-12-05: ", "Hitap: Ali"]);
    expect(splitDatePrefix("(2026-12-05) Kısa yaz.")).toEqual(["(2026-12-05) ", "Kısa yaz."]);
    expect(splitDatePrefix("2026-12-05 — Akşam çalışır")).toEqual([
      "2026-12-05 — ",
      "Akşam çalışır",
    ]);
    expect(splitDatePrefix("Ad: Ali")).toEqual(["", "Ad: Ali"]);
  });
});
