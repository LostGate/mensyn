import { describe, expect, it } from "vitest";
import { RATE_LIMIT_LOG, REJECTED_LOG_GAP_MS, rateLimitLogger } from "./rate-limit-log";

function setup() {
  const lines: [string, Record<string, unknown>, string][] = [];
  let t = 1_000_000;
  const logger = rateLimitLogger(
    {
      info: (f, m) => lines.push(["info", f as Record<string, unknown>, m]),
      warn: (f, m) => lines.push(["warn", f as Record<string, unknown>, m]),
    },
    () => t,
  );
  return { lines, logger, advance: (ms: number) => (t += ms) };
}

describe("kota log satırı", () => {
  it("durum yalnız değişince yazılır; pencereler ayrı izlenir", () => {
    const { lines, logger } = setup();
    logger({ status: "allowed", rateLimitType: "five_hour", utilization: 0.412 });
    logger({ status: "allowed", rateLimitType: "five_hour", utilization: 0.42 });
    logger({ status: "allowed", rateLimitType: "seven_day" });
    logger({ status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.91 });
    expect(lines).toEqual([
      ["info", { status: "allowed", type: "five_hour", percent: 41.2 }, RATE_LIMIT_LOG],
      ["info", { status: "allowed", type: "seven_day" }, RATE_LIMIT_LOG],
      [
        "info",
        { status: "allowed_warning", type: "five_hour", percent: 91, previous: "allowed" },
        RATE_LIMIT_LOG,
      ],
    ]);
  });

  it("ret uyarı düzeyinde ve sıfırlanma zamanıyla yazılır; tekrarı aralıkla sınırlıdır", () => {
    const { lines, logger, advance } = setup();
    const rejected = {
      status: "rejected" as const,
      rateLimitType: "five_hour",
      resetsAt: 1_800_000_000,
    };
    logger(rejected);
    logger(rejected);
    expect(lines).toEqual([
      [
        "warn",
        { status: "rejected", type: "five_hour", resetsAt: "2027-01-15T08:00:00.000Z" },
        RATE_LIMIT_LOG,
      ],
    ]);
    advance(REJECTED_LOG_GAP_MS);
    logger(rejected);
    expect(lines).toHaveLength(2);
    expect(lines[1]![0]).toBe("warn");
    logger({ status: "allowed", rateLimitType: "five_hour" });
    expect(lines[2]).toEqual([
      "info",
      { status: "allowed", type: "five_hour", previous: "rejected" },
      RATE_LIMIT_LOG,
    ]);
  });
});
