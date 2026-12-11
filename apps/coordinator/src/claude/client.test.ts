import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  clientAppLabel,
  describeToolUse,
  isQuotaMessage,
  parseResetTime,
  sdkEnvironment,
} from "./client";

describe("kota algılama", () => {
  it("SDK'nın fırlattığı limit hatalarını tanır", () => {
    expect(
      isQuotaMessage(
        new Error(
          "Claude Code returned an error result: You've hit your session limit · resets 5am (Europe/Istanbul)",
        ),
      ),
    ).toBe(true);
    expect(isQuotaMessage("usage limit reached")).toBe(true);
    expect(isQuotaMessage(new Error("ENOENT: dosya yok"))).toBe(false);
  });

  it("sıfırlanma saatini yakalar; geçmişteyse ertesi güne atar", () => {
    const now = new Date(2026, 8, 26, 2, 30);
    const at5 = parseResetTime("resets 5am (Europe/Istanbul)", now);
    expect(at5?.getHours()).toBe(5);
    expect(at5?.getDate()).toBe(26);
    const at1 = parseResetTime("resets 1am", now);
    expect(at1?.getDate()).toBe(27);
    expect(parseResetTime("resets at 14:30", now)?.getMinutes()).toBe(30);
    expect(parseResetTime("resets 12pm", now)?.getHours()).toBe(12);
    expect(parseResetTime("limit doldu", now)).toBeNull();
  });
});

describe("sdkEnvironment", () => {
  it("abonelik modunda API anahtarını ve iç içe oturum değişkenlerini temizler", () => {
    process.env.ANTHROPIC_API_KEY = "x";
    process.env.CLAUDECODE = "1";
    process.env.CLAUDE_CODE_ENTRYPOINT = "y";
    const env = sdkEnvironment("subscription");
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDECODE).toBeUndefined();
    expect(env.CLAUDE_CODE_ENTRYPOINT).toBeUndefined();
    expect(sdkEnvironment("apikey").ANTHROPIC_API_KEY).toBe("x");
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.CLAUDECODE;
    delete process.env.CLAUDE_CODE_ENTRYPOINT;
  });
});

describe("describeToolUse", () => {
  it("araç çağrılarını kısa eylemlere çevirir", () => {
    const cwd = "C:\\wt";
    expect(describeToolUse("Read", { file_path: "C:\\wt\\a\\b.md" }, cwd)).toBe(
      `Read file: ${join("a", "b.md")}`,
    );
    expect(describeToolUse("Bash", { command: "npm test" }, cwd)).toBe("Command: npm test");
    expect(describeToolUse("mcp__workspace__adim_bildir", {}, cwd)).toBeNull();
  });
});

describe("clientAppLabel", () => {
  it("SDK'ya kök package.json sürümüyle mensyn olarak tanıtır; CLI'ya etiket geçmez", () => {
    const root = JSON.parse(
      readFileSync(new URL("../../../../package.json", import.meta.url), "utf8"),
    ) as { version: string };
    expect(clientAppLabel()).toBe(`mensyn/${root.version}`);
    expect(sdkEnvironment("subscription").CLAUDE_AGENT_SDK_CLIENT_APP).toBe(
      `mensyn/${root.version}`,
    );
    expect(clientAppLabel("C:/yok/package.json")).toBe("mensyn");
  });
});
