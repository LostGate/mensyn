import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", () => ({ execFileSync: vi.fn(() => "{}") }));

import { permittedAccounts } from "./tailnet";

afterEach(() => {
  delete process.env.WORKSPACE_REMOTE_ACCESS;
  delete process.env.TAILSCALE_ALLOWED;
});

describe("koordinatör: izinli tailnet hesapları", () => {
  it("uzak erişim kapalıyken TAILSCALE_ALLOWED yok sayılır", () => {
    process.env.TAILSCALE_ALLOWED = "a@ornek.com, b@ornek.com";
    expect(permittedAccounts()).toEqual([]);
    process.env.WORKSPACE_REMOTE_ACCESS = "off";
    expect(permittedAccounts()).toEqual([]);
  });

  it("açıkken ayardaki hesaplar döner", () => {
    process.env.TAILSCALE_ALLOWED = "a@ornek.com, b@ornek.com";
    process.env.WORKSPACE_REMOTE_ACCESS = "on";
    expect(permittedAccounts()).toEqual(["a@ornek.com", "b@ornek.com"]);
  });
});
