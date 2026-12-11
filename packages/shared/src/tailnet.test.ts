import { describe, expect, it } from "vitest";
import { tailnetResolve, remoteAccess, wsAddress, localRequestAudit } from "./tailnet";

const status = JSON.stringify({
  Self: { DNSName: "home-pc-1.tail0000.ts.net.", UserID: 42 },
  User: { "42": { LoginName: "Owner@example.com" }, "7": { LoginName: "baska@x.com" } },
});
const tailnet = tailnetResolve(status);

describe("tailnet", () => {
  it("tailscale status çıktısından ad ve sahip", () => {
    expect(tailnet).toEqual({ host: "home-pc-1.tail0000.ts.net", sahip: "owner@example.com" });
    expect(tailnetResolve("tailscale yok")).toBeNull();
    expect(tailnetResolve("{}")).toBeNull();
  });

  it("yerel istek geçer; tailnet'ten yalnız izinli hesap", () => {
    expect(remoteAccess({ host: "127.0.0.1:4100", tailnet })).toBe("yerel");
    const remote = { host: "home-pc-1.tail0000.ts.net", tailnet };
    expect(remoteAccess({ ...remote, login: "owner@example.com" })).toBe("izinli");
    expect(remoteAccess({ ...remote, login: "baska@x.com" })).toBe("red");
    // kimlik başlığı yoksa (ör. serve dışı ya da etiketli cihaz) reddedilir
    expect(remoteAccess(remote)).toBe("red");
    // köken tailnet ama host yerel görünse bile kimlik şart
    expect(
      remoteAccess({
        host: "127.0.0.1:4101",
        origin: "https://home-pc-1.tail0000.ts.net",
        tailnet,
      }),
    ).toBe("red");
    // açık izin listesi sahibin yerine geçer
    expect(remoteAccess({ ...remote, login: "baska@x.com", izinli: ["baska@x.com"] })).toBe(
      "izinli",
    );
    // tailscale yoksa tailnet isteği kimse için kabul edilmez
    expect(remoteAccess({ ...remote, login: "owner@example.com", tailnet: null })).toBe("red");
  });

  it("ws adresi: HTTPS'te aynı köken (wss), yerelde doğrudan port", () => {
    expect(
      wsAddress(
        {
          protocol: "https:",
          host: "home-pc-1.tail0000.ts.net",
          hostname: "home-pc-1.tail0000.ts.net",
        },
        4101,
        "/sohbet",
      ),
    ).toBe("wss://home-pc-1.tail0000.ts.net/sohbet");
    expect(
      wsAddress({ protocol: "http:", host: "127.0.0.1:4100", hostname: "127.0.0.1" }, 4101, "/ses"),
    ).toBe("ws://127.0.0.1:4101/ses");
  });
});

describe("yerel istek denetimi (DNS rebinding ve CSRF)", () => {
  const local = "127.0.0.1:4100";
  const json = { contentType: "application/json", govdeVar: true };
  const post = (o: Partial<Parameters<typeof localRequestAudit>[0]>) =>
    localRequestAudit({ method: "POST", host: local, ...o });

  it("Host yalnız yerel ad ya da tailnet adı", () => {
    expect(localRequestAudit({ method: "GET", host: "evil.example" })).toBe("host");
    expect(localRequestAudit({ method: "GET", host: "evil.example:4100" })).toBe("host");
    expect(localRequestAudit({ method: "GET", host: "127.0.0.1.evil.example" })).toBe("host");
    expect(localRequestAudit({ method: "GET", host: null })).toBe("host");
    expect(post({ host: "evil.example", origin: "http://evil.example", ...json })).toBe("host");
    // X-Forwarded-Host de aynı kurala tabi (rebinding sayfası kendi başlığını ekleyemesin)
    expect(localRequestAudit({ method: "GET", host: local, forwardedHost: "evil.example" })).toBe(
      "host",
    );
    for (const host of [
      local,
      "localhost:4100",
      "[::1]:4100",
      "LOCALHOST:4213",
      "pc.tail0.ts.net",
    ]) {
      expect(localRequestAudit({ method: "GET", host })).toBe("gec");
    }
  });

  it("yabancı kökenden durum değiştiren istek reddedilir", () => {
    expect(post({ origin: "http://evil.example", ...json })).toBe("koken");
    expect(post({ origin: "https://evil.example", ...json })).toBe("koken");
    expect(post({ origin: "null", ...json })).toBe("koken");
    // aynı bilgisayardaki başka port başka kökendir
    expect(post({ origin: "http://127.0.0.1:3000", ...json })).toBe("koken");
    expect(post({ origin: "http://localhost:3000", ...json })).toBe("koken");
    // tailnet adı HTTPS olmadan sayılmaz
    expect(post({ origin: "http://pc.tail0.ts.net", ...json })).toBe("koken");
    expect(post({ secFetchSite: "cross-site", ...json })).toBe("koken");
    expect(post({ secFetchSite: "same-site", origin: "http://127.0.0.1:3000", ...json })).toBe(
      "koken",
    );
    for (const method of ["PUT", "PATCH", "DELETE", "delete"]) {
      expect(localRequestAudit({ method, host: local, origin: "http://evil.example" })).toBe(
        "koken",
      );
    }
  });

  it("tarayıcıdan düz form/metin gövdesi reddedilir; JSON ve multipart geçer", () => {
    const o = { origin: "http://127.0.0.1:4100", govdeVar: true };
    expect(post({ ...o, contentType: "text/plain;charset=UTF-8" })).toBe("icerik");
    expect(post({ ...o, contentType: "application/x-www-form-urlencoded" })).toBe("icerik");
    expect(post({ ...o })).toBe("icerik");
    expect(post({ ...o, contentType: "application/json; charset=utf-8" })).toBe("gec");
    expect(post({ ...o, contentType: "multipart/form-data; boundary=x" })).toBe("gec");
    // gövdesiz POST (durdur, güncelle düğmeleri) içerik türü istemez
    expect(post({ origin: "http://127.0.0.1:4100", govdeVar: false })).toBe("gec");
  });

  it("meşru yollar geçer: yerel arayüz, Electron, telefon (tailnet), araçlar", () => {
    expect(post({ origin: "http://127.0.0.1:4100", secFetchSite: "same-origin", ...json })).toBe(
      "gec",
    );
    expect(post({ host: "localhost:4100", origin: "http://localhost:4100", ...json })).toBe("gec");
    // localhost ↔ 127.0.0.1 aynı port: aynı bilgisayar
    expect(post({ origin: "http://localhost:4100", ...json })).toBe("gec");
    // ayrı porttaki deneme sunucusu kendi kökeniyle
    expect(post({ host: "127.0.0.1:4213", origin: "http://127.0.0.1:4213", ...json })).toBe("gec");
    // tailscale serve: Host 127.0.0.1:<port>, köken tailnet HTTPS (hesap denetimi uzakErisim'de)
    expect(post({ origin: "https://pc.tail0.ts.net", ...json })).toBe("gec");
    expect(
      post({
        host: "pc.tail0.ts.net",
        origin: "https://pc.tail0.ts.net",
        secFetchSite: "none",
        ...json,
      }),
    ).toBe("gec");
    // köken başlığı olmayan araç çağrıları (curl, is/onay/ekip, iOS Kestirmeler, sağlık kontrolü)
    expect(post({ contentType: "application/x-www-form-urlencoded", govdeVar: true })).toBe("gec");
    expect(post({})).toBe("gec");
    expect(localRequestAudit({ method: "GET", host: local, origin: "http://evil.example" })).toBe(
      "gec",
    );
  });
});
