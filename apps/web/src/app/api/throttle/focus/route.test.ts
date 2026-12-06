import { existsSync, rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DELETE, GET, POST } from "./route";

// THROTTLE_FOCUS test başına geçici dosya (vitest.ortam.mts)
const file = () => process.env.THROTTLE_FOCUS!;
const open = (body?: unknown) =>
  POST(
    new Request("http://x", {
      method: "POST",
      body: body === undefined ? "" : JSON.stringify(body),
    }),
  );

describe("/api/throttle/focus", () => {
  afterEach(() => rmSync(file(), { force: true }));

  it("kapalıyken GET kapalı; POST gövdesiz 30 dk açar, DELETE kapatır", async () => {
    expect(await GET().json()).toEqual({ acik: false });
    const r = await open();
    expect(r.status).toBe(200);
    const o = await r.json();
    expect(o.acik).toBe(true);
    expect(o.acan).toBe("arayuz");
    expect(Date.parse(o.bitis) - Date.parse(o.acildi)).toBe(30 * 60_000);
    expect((await GET().json()).acik).toBe(true);
    const k = await DELETE().json();
    expect(k).toMatchObject({ acik: false, acikti: true });
    expect(existsSync(file())).toBe(false);
  });

  it("dk ve açan verilir; geçersiz süre ve bozuk JSON 400", async () => {
    const o = await (await open({ dk: 5, acan: "koordinator" })).json();
    expect(Date.parse(o.bitis) - Date.parse(o.acildi)).toBe(5 * 60_000);
    expect(o.acan).toBe("koordinator");
    expect((await open({ dk: 0 })).status).toBe(400);
    expect((await open({ dk: 999 })).status).toBe(400);
    const broken = await POST(new Request("http://x", { method: "POST", body: "{" }));
    expect(broken.status).toBe(400);
  });
});
