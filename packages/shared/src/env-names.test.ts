import { describe, expect, it } from "vitest";
import { envBoth, envValue } from "./env-names";

describe("envValue", () => {
  it("prefers the new name", () => {
    expect(envValue("NEW", "OLD", { NEW: "a", OLD: "b" })).toBe("a");
  });
  it("falls back to the old name", () => {
    expect(envValue("NEW", "OLD", { OLD: "b" })).toBe("b");
  });
  it("returns undefined when neither is set", () => {
    expect(envValue("NEW", "OLD", {})).toBeUndefined();
  });
  it("reads process.env by default", () => {
    process.env.ENV_NAMES_TEST_OLD = "x";
    expect(envValue("ENV_NAMES_TEST_NEW", "ENV_NAMES_TEST_OLD")).toBe("x");
    delete process.env.ENV_NAMES_TEST_OLD;
  });
});

describe("envBoth", () => {
  it("sets both names", () => {
    expect(envBoth("NEW", "OLD", "v")).toEqual({ NEW: "v", OLD: "v" });
  });
});
