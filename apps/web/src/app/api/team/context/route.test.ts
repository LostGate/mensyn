// Kart halkasının ölçüm isteği (POST): köken ve rol denetimi, terminal kanalına iletim.
import { beforeEach, describe, expect, it, vi } from "vitest";

const measure = vi.fn(async () => "olculuyor" as const);
vi.mock("@/lib/context-measure", () => ({ requestContextMeasure: measure }));

const { POST } = await import("./route");

const request = (role: string, origin = "http://127.0.0.1:4100") =>
  new Request(`http://127.0.0.1:4100/api/team/context?role=${role}`, {
    method: "POST",
    headers: { origin, host: "127.0.0.1:4100" },
  });

describe("POST /api/team/context", () => {
  beforeEach(() => measure.mockClear());

  it("geçerli rolü terminal kanalına iletir, sonucu döner", async () => {
    const res = await POST(request("calisan1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "olculuyor" });
    expect(measure).toHaveBeenCalledWith("calisan1", expect.any(Number));
  });

  it("geçersiz rol ve yabancı köken reddedilir", async () => {
    expect((await POST(request("../x"))).status).toBe(400);
    expect((await POST(request("calisan1", "https://evil.example"))).status).toBe(403);
    expect(measure).not.toHaveBeenCalled();
  });
});
