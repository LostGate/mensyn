import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tailnet = vi.hoisted(() => ({
  bilgi: { host: "pc.tail0.ts.net", sahip: "sahip@ornek.test" } as {
    host: string;
    sahip: string | null;
  } | null,
}));
vi.mock("@/lib/tailnet", () => ({
  tailnetInfo: () => tailnet.bilgi,
  permittedAccounts: () => [],
}));

const { proxy } = await import("./proxy");

const istek = (
  yol: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
) =>
  new NextRequest(new URL(yol, "http://127.0.0.1:4100"), {
    method: init.method ?? "GET",
    headers: { host: "127.0.0.1:4100", ...init.headers },
    ...(init.body !== undefined ? { body: init.body } : {}),
  });

const json = (origin?: string, ek: Record<string, string> = {}) => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
    "content-length": "17",
    ...(origin ? { origin } : {}),
    ...ek,
  },
  body: '{"metin":"selam"}',
});

describe("proxy: başka sitelere karşı", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn")
      .mockImplementation(() => undefined)
      .mockClear();
  });

  it("Host: evil.example (DNS rebinding) okuma ve yazmada reddedilir", async () => {
    const r1 = proxy(istek("/api/sohbet", { headers: { host: "evil.example" } }));
    expect(r1.status).toBe(403);
    expect(await r1.text()).toContain("adresle");
    const yaz = json("http://evil.example", { host: "evil.example:4100" });
    expect(proxy(istek("/api/sohbet/izin", yaz)).status).toBe(403);
  });

  it("yabancı kökenden POST reddedilir; günlüğe nedeniyle düşer", () => {
    expect(proxy(istek("/api/sohbet", json("https://evil.example"))).status).toBe(403);
    expect(proxy(istek("/api/sohbet/izin", json("null"))).status).toBe(403);
    expect(
      proxy(
        istek("/api/sohbet", {
          method: "POST",
          headers: {
            origin: "http://127.0.0.1:4100",
            "content-type": "text/plain;charset=UTF-8",
            "content-length": "17",
          },
          body: '{"metin":"selam"}',
        }),
      ).status,
    ).toBe(403);
    const kayit = vi.mocked(console.warn).mock.calls.map((c) => JSON.parse(String(c[0])));
    expect(kayit.map((k) => k.neden)).toEqual(["koken", "koken", "icerik"]);
  });

  it("meşru yollar geçer: yerel arayüz, araç çağrısı, tailnet'ten izinli hesap", () => {
    const gecti = (r: Response) => r.headers.get("x-middleware-next") === "1";
    expect(gecti(proxy(istek("/api/saglik")))).toBe(true);
    expect(gecti(proxy(istek("/api/sohbet", json("http://127.0.0.1:4100"))))).toBe(true);
    // araç (curl, is/onay/ekip): köken başlığı yok
    expect(gecti(proxy(istek("/api/kuyruk", json())))).toBe(true);
    // gövdesiz düğme isteği
    expect(
      gecti(
        proxy(
          istek("/api/sohbet/durdur", {
            method: "POST",
            headers: { origin: "http://127.0.0.1:4100", "content-length": "0" },
          }),
        ),
      ),
    ).toBe(true);
    // telefon: tailscale serve Host'u 127.0.0.1:4100 geçirir, köken tailnet, kimlik başlığı izinli
    expect(
      gecti(
        proxy(
          istek(
            "/api/sohbet",
            json("https://pc.tail0.ts.net", { "tailscale-user-login": "sahip@ornek.test" }),
          ),
        ),
      ),
    ).toBe(true);
  });

  it("tailnet kökeni izinsiz hesapla hâlâ reddedilir", () => {
    const r = proxy(
      istek(
        "/api/sohbet",
        json("https://pc.tail0.ts.net", { "tailscale-user-login": "baska@ornek.test" }),
      ),
    );
    expect(r.status).toBe(403);
  });
});
