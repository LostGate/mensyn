import { afterEach, describe, expect, it, vi } from "vitest";

const exec = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFileSync: exec }));

import { tailnetInfo } from "./tailnet";

const status = JSON.stringify({
  Self: { DNSName: "pc.tail1.ts.net.", UserID: 1 },
  User: { "1": { LoginName: "sahip@ornek.com" } },
});

describe("web: uzak erişim anahtarı", () => {
  afterEach(() => {
    delete process.env.WORKSPACE_REMOTE_ACCESS;
    exec.mockReset();
  });

  it("kapalıyken (yeni kurulum) tailnet yok sayılır, tailscale çağrılmaz", () => {
    expect(tailnetInfo(1)).toBeNull();
    process.env.WORKSPACE_REMOTE_ACCESS = "off";
    expect(tailnetInfo(2)).toBeNull();
    expect(exec).not.toHaveBeenCalled();
  });

  it("açıkça açılınca bu bilgisayarın tailnet bilgisi okunur", () => {
    process.env.WORKSPACE_REMOTE_ACCESS = "on";
    exec.mockReturnValue(status);
    expect(tailnetInfo(10_000_000)).toEqual({ host: "pc.tail1.ts.net", sahip: "sahip@ornek.com" });
  });
});
