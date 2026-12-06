import { afterEach, describe, expect, it } from "vitest";
import {
  EXPECTED_EXIT_WINDOW_MS,
  claudeExitExpected,
  expectClaudeExit,
  resetExpectedExit,
} from "./expected-exit";

describe("bilerek kapatma penceresi", () => {
  afterEach(resetExpectedExit);

  it("işaret yokken çıkış beklenmez", () => {
    expect(claudeExitExpected(1_000)).toBe(false);
  });

  it("işaretten sonra pencere boyunca beklenir, pencere bitince beklenmez", () => {
    expectClaudeExit(1_000);
    expect(claudeExitExpected(1_001)).toBe(true);
    expect(claudeExitExpected(1_000 + EXPECTED_EXIT_WINDOW_MS - 1)).toBe(true);
    // Güncelleme başarısız olup servis ayakta kaldıysa sonraki çıkışlar yine uyarıdır.
    expect(claudeExitExpected(1_000 + EXPECTED_EXIT_WINDOW_MS)).toBe(false);
  });
});
