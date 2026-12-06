import { describe, expect, it } from "vitest";
import { windowScript } from "./window";

function run(win: Record<string, unknown>) {
  const dataset: Record<string, string> = {};
  new Function("document", "window", windowScript)({ documentElement: { dataset } }, win);
  return dataset;
}

describe("pencereBetigi", () => {
  it("çerçevesiz Electron penceresini işaretler", () => {
    expect(run({ workspaceMasaustu: { pencere: "cercevesiz" } })).toEqual({
      pencere: "cercevesiz",
    });
  });

  it("tarayıcıda ve eski masaüstü sürümünde dokunmaz", () => {
    expect(run({})).toEqual({});
    expect(run({ workspaceMasaustu: {} })).toEqual({});
    expect(run({ workspaceMasaustu: { pencere: "baska" } })).toEqual({});
  });
});
