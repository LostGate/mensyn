// Kullanım göstergesinin kurulu `claude` yolu: `get_usage` yanıtı ve `rate_limit_event` yedeği.
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { beforeEach, describe, expect, it } from "vitest";
import { openClaude, type CliOptions } from "./cli-process";
import {
  FALLBACK_MAX_AGE_MS,
  fetchPlanUsageCli,
  noteRateLimit,
  resetSeenRateLimits,
  usageFromControl,
  usageFromEvents,
  type CliOpener,
} from "./usage-cli";

const T0 = Date.parse("2026-12-04T20:00:00Z");

// Kurulu claude 2.1.334'ten kaydedilmiş yanıtın kullanılan alanları.
const CONTROL = {
  subscription_type: "max",
  rate_limits_available: true,
  rate_limits: {
    five_hour: {
      utilization: 28,
      resets_at: "2026-12-05T00:00:00.115735+00:00",
      utilization_precise: 27.7,
    },
    seven_day: { utilization: 66, resets_at: "2026-12-05T14:00:00.115755+00:00" },
    seven_day_opus: null,
  },
};

// Aynı sürümden kaydedilmiş olay: oranlar 0–1, zamanlar Unix saniye.
const EVENT = {
  status: "allowed" as const,
  resetsAt: 1796428800,
  rateLimitType: "five_hour",
  unifiedWindows: {
    five_hour: { utilization: 0.29, resetsAt: 1796428800, status: "allowed" },
    seven_day: { utilization: 0.65, resetsAt: 1796479200, status: "allowed" },
  },
};

const opener = (control: () => Promise<unknown>) => {
  const seen: { options?: CliOptions; request?: unknown; closed: boolean } = { closed: false };
  const open: CliOpener = (options) => {
    seen.options = options;
    return {
      control: (request) => {
        seen.request = request;
        return control();
      },
      close: () => {
        seen.closed = true;
      },
    };
  };
  return { open, seen };
};

beforeEach(() => resetSeenRateLimits());

describe("get_usage yanıtı", () => {
  it("iki pencereyi ve aboneliği okur", () => {
    expect(usageFromControl(CONTROL, new Date(T0))).toEqual({
      fetchedAt: new Date(T0).toISOString(),
      subscription: "max",
      session: { utilization: 28, resetsAt: "2026-12-05T00:00:00.115735+00:00" },
      week: { utilization: 66, resetsAt: "2026-12-05T14:00:00.115755+00:00" },
    });
  });

  it("veri yoksa null", () => {
    expect(usageFromControl({ ...CONTROL, rate_limits_available: false })).toBeNull();
    expect(usageFromControl(null)).toBeNull();
    expect(usageFromControl({})).toBeNull();
  });
});

describe("rate_limit_event yedeği", () => {
  it("pencere dökümündeki oranları yüzdeye, zamanı ISO'ya çevirir", () => {
    noteRateLimit(EVENT, T0);
    expect(usageFromEvents(T0 + 60_000)).toEqual({
      fetchedAt: new Date(T0 + 60_000).toISOString(),
      subscription: null,
      session: { utilization: 29, resetsAt: new Date(1796428800 * 1000).toISOString() },
      week: { utilization: 65, resetsAt: new Date(1796479200 * 1000).toISOString() },
    });
  });

  it("pencere dökümü yoksa belgeli tek pencere alanlarını kullanır", () => {
    noteRateLimit(
      { status: "allowed_warning", utilization: 0.912, rateLimitType: "seven_day" },
      T0,
    );
    const s = usageFromEvents(T0);
    expect(s?.week).toEqual({ utilization: 91.2, resetsAt: null });
    expect(s?.session).toBeNull();
  });

  it("eski veri kullanılmaz; hiç veri yoksa null", () => {
    expect(usageFromEvents(T0)).toBeNull();
    noteRateLimit(EVENT, T0);
    expect(usageFromEvents(T0 + FALLBACK_MAX_AGE_MS + 1)).toBeNull();
  });

  it("oran taşımayan olay saklı değeri silmez", () => {
    noteRateLimit(EVENT, T0);
    noteRateLimit({ status: "allowed" }, T0 + 1000);
    expect(usageFromEvents(T0 + 2000)?.session?.utilization).toBe(29);
  });

  it("süreçten geçen her olay kendiliğinden kaydedilir", async () => {
    const child = new EventEmitter() as EventEmitter & {
      stdin: PassThrough;
      stdout: PassThrough;
      stderr: PassThrough;
      kill: () => boolean;
    };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => true;
    openClaude(
      { cwd: "C:\\x", env: {}, exe: "claude.exe" },
      { spawn: () => child as unknown as ChildProcessWithoutNullStreams },
    );
    child.stdout.write(JSON.stringify({ type: "rate_limit_event", rate_limit_info: EVENT }) + "\n");
    await new Promise((r) => setTimeout(r, 5));
    expect(usageFromEvents()?.week?.utilization).toBe(65);
  });
});

describe("fetchPlanUsageCli", () => {
  it("model çağırmadan sorar: araçsız, ayarsız, bağlayıcısız; süreç kapanır", async () => {
    const { open, seen } = opener(async () => CONTROL);
    const snapshot = await fetchPlanUsageCli("C:\\repo", { A: "1" }, open);
    expect(snapshot?.session?.utilization).toBe(28);
    expect(snapshot?.subscription).toBe("max");
    expect(seen.options).toMatchObject({
      cwd: "C:\\repo",
      env: { A: "1" },
      tools: [],
      settingSources: [],
      settings: { disableClaudeAiConnectors: true },
    });
    expect(seen.request).toMatchObject({ subtype: "get_usage" });
    expect(seen.closed).toBe(true);
  });

  it("denetim isteği çalışmazsa son görülen olaylara düşer", async () => {
    noteRateLimit(EVENT);
    const { open, seen } = opener(async () => {
      throw new Error("Control request failed: unknown subtype");
    });
    const snapshot = await fetchPlanUsageCli("C:\\repo", {}, open);
    expect(snapshot?.session?.utilization).toBe(29);
    expect(snapshot?.subscription).toBeNull();
    expect(seen.closed).toBe(true);
  });

  it("süreç açılamaz ve olay da yoksa null", async () => {
    const snapshot = await fetchPlanUsageCli("C:\\repo", {}, () => {
      throw new Error("claude not found");
    });
    expect(snapshot).toBeNull();
  });
});
